"""Image and PDF preprocessing for passport scanning."""

import base64
import io
from typing import List, Optional, Tuple

import cv2
import fitz  # PyMuPDF
import numpy as np
from PIL import Image, ImageOps

try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
    HEIF_SUPPORTED = True
except ImportError:
    HEIF_SUPPORTED = False


def _cap_resolution(img: np.ndarray, max_side: int = 1450) -> np.ndarray:
    """Downscale oversized images/pages to keep OCR fast and memory low."""
    h, w = img.shape[:2]
    longest = max(h, w)
    if longest <= max_side:
        return img
    scale = max_side / float(longest)
    new_w = max(1, int(round(w * scale)))
    new_h = max(1, int(round(h * scale)))
    return cv2.resize(img, (new_w, new_h), interpolation=cv2.INTER_AREA)


def load_pages_from_bytes(file_bytes: bytes, filename: str, max_pages: int = 15) -> List[np.ndarray]:
    """Load an uploaded PDF or image file into a list of RGB numpy arrays."""
    ext = (filename.rsplit(".", 1)[-1] if "." in filename else "").lower()

    if ext == "pdf" or file_bytes[:4] == b"%PDF":
        pages: List[np.ndarray] = []
        doc = fitz.open(stream=file_bytes, filetype="pdf")
        try:
            num_pages = min(len(doc), max_pages)
            for i in range(num_pages):
                page = doc[i]
                # Render at ~150 DPI (fast & memory-safe for cloud OCR)
                zoom = 150.0 / 72.0
                mat = fitz.Matrix(zoom, zoom)
                pix = page.get_pixmap(matrix=mat, alpha=False)
                img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n).copy()
                if pix.n == 4:
                    img = cv2.cvtColor(img, cv2.COLOR_RGBA2RGB)
                pages.append(_cap_resolution(img))
        finally:
            doc.close()
        return pages

    # Image file (including multi-frame TIFF/GIF)
    pil_img = Image.open(io.BytesIO(file_bytes))
    pages = []
    n_frames = getattr(pil_img, "n_frames", 1)
    for frame_idx in range(min(n_frames, max_pages)):
        try:
            pil_img.seek(frame_idx)
        except EOFError:
            break
        frame = ImageOps.exif_transpose(pil_img)
        if frame.mode != "RGB":
            frame = frame.convert("RGB")
        pages.append(_cap_resolution(np.array(frame)))
    return pages


def rotate_image(img: np.ndarray, angle: int) -> np.ndarray:
    """Rotate image by 0, 90, 180, or 270 degrees clockwise."""
    norm = angle % 360
    if norm == 90:
        return cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)
    if norm == 180:
        return cv2.rotate(img, cv2.ROTATE_180)
    if norm == 270:
        return cv2.rotate(img, cv2.ROTATE_90_COUNTERCLOCKWISE)
    return img


def crop_image_normalized(img: np.ndarray, crop_box: Tuple[float, float, float, float]) -> np.ndarray:
    """Crop image using normalized (x, y, w, h) coordinates in [0, 1]."""
    h, w = img.shape[:2]
    x, y, cw, ch = crop_box
    x1 = max(0, min(w - 1, int(round(x * w))))
    y1 = max(0, min(h - 1, int(round(y * h))))
    x2 = max(x1 + 10, min(w, int(round((x + cw) * w))))
    y2 = max(y1 + 10, min(h, int(round((y + ch) * h))))
    return img[y1:y2, x1:x2]


def detect_and_warp_document(img: np.ndarray) -> np.ndarray:
    """Detect outer rectangular passport boundary on contrasting backgrounds and warp perspective."""
    h, w = img.shape[:2]
    img_area = float(h * w)
    if img_area <= 0:
        return img

    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    edged = cv2.Canny(blur, 40, 140)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (7, 7))
    closed = cv2.morphologyEx(edged, cv2.MORPH_CLOSE, kernel)

    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return img

    contours = sorted(contours, key=cv2.contourArea, reverse=True)[:5]
    for cnt in contours:
        area = cv2.contourArea(cnt)
        # Only warp if document is a substantial sub-region (25% to 85% of frame)
        if not (0.25 * img_area <= area <= 0.85 * img_area):
            continue
        peri = cv2.arcLength(cnt, True)
        approx = cv2.approxPolyDP(cnt, 0.02 * peri, True)
        if len(approx) == 4:
            pts = approx.reshape(4, 2).astype(np.float32)
            s = pts.sum(axis=1)
            diff = np.diff(pts, axis=1)
            tl = pts[np.argmin(s)]
            br = pts[np.argmax(s)]
            tr = pts[np.argmin(diff)]
            bl = pts[np.argmax(diff)]
            rect = np.array([tl, tr, br, bl], dtype=np.float32)

            width_a = np.linalg.norm(br - bl)
            width_b = np.linalg.norm(tr - tl)
            max_w = int(max(width_a, width_b))

            height_a = np.linalg.norm(tr - br)
            height_b = np.linalg.norm(tl - bl)
            max_h = int(max(height_a, height_b))

            if max_w < 300 or max_h < 200:
                continue

            dst = np.array(
                [[0, 0], [max_w - 1, 0], [max_w - 1, max_h - 1], [0, max_h - 1]],
                dtype=np.float32,
            )
            mat = cv2.getPerspectiveTransform(rect, dst)
            return cv2.warpPerspective(img, mat, (max_w, max_h), flags=cv2.INTER_CUBIC)

    return img


def deskew_image(img: np.ndarray, max_angle: float = 12.0) -> np.ndarray:
    """Correct small tilt/skew in scanned documents using text-line orientation."""
    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    # Invert and threshold to highlight text
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    thresh = cv2.adaptiveThreshold(
        blur, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 25, 15
    )
    # Dilate horizontally to connect characters into text lines
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (25, 3))
    dilated = cv2.dilate(thresh, kernel, iterations=1)

    contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    angles: List[float] = []
    h, w = gray.shape
    min_area = (w * h) * 0.0005

    for cnt in contours:
        if cv2.contourArea(cnt) < min_area:
            continue
        rect = cv2.minAreaRect(cnt)
        (_, _), (rw, rh), ang = rect
        if rw < rh:
            ang += 90.0
        if abs(ang) <= max_angle:
            angles.append(ang)

    if not angles:
        return img

    median_angle = float(np.median(angles))
    if abs(median_angle) < 0.4:
        return img

    center = (w / 2.0, h / 2.0)
    rot_mat = cv2.getRotationMatrix2D(center, median_angle, 1.0)
    return cv2.warpAffine(img, rot_mat, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def enhance_for_ocr(img: np.ndarray, strong: bool = False) -> np.ndarray:
    """Enhance low-resolution, blurry, or unevenly lit passport scans for OCR."""
    h, w = img.shape[:2]
    out = img.copy()

    # Upscale low-resolution scans so characters are crisp for OCR
    min_dim = min(h, w)
    if min_dim < 900:
        scale = min(2.2, 1100.0 / max(1, min_dim))
        out = cv2.resize(out, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_CUBIC)

    # Mild denoise
    if strong:
        out = cv2.bilateralFilter(out, 5, 40, 40)

    # CLAHE contrast normalization on L channel (handles uneven lighting)
    lab = cv2.cvtColor(out, cv2.COLOR_RGB2LAB)
    l_ch, a_ch, b_ch = cv2.split(lab)
    clip = 2.6 if strong else 1.8
    clahe = cv2.createCLAHE(clipLimit=clip, tileGridSize=(8, 8))
    l_enhanced = clahe.apply(l_ch)
    out = cv2.cvtColor(cv2.merge((l_enhanced, a_ch, b_ch)), cv2.COLOR_LAB2RGB)

    # Gentle unsharp mask for slight blur
    gaussian = cv2.GaussianBlur(out, (0, 0), 1.2)
    weight = 1.45 if strong else 1.25
    out = cv2.addWeighted(out, weight, gaussian, -(weight - 1.0), 0)
    return out


def image_to_base64_jpeg(img: np.ndarray, max_width: int = 1200, quality: int = 86) -> str:
    """Encode an RGB numpy array as a base64 data URI JPEG for preview."""
    h, w = img.shape[:2]
    preview = img
    if w > max_width:
        scale = max_width / float(w)
        preview = cv2.resize(img, (max_width, int(h * scale)), interpolation=cv2.INTER_AREA)
    bgr = cv2.cvtColor(preview, cv2.COLOR_RGB2BGR)
    ok, buf = cv2.imencode(".jpg", bgr, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        return ""
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"
