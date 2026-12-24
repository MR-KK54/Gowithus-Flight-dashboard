import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileText,
  Loader2,
  Mail,
  Move,
  RotateCcw,
  RotateCw,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { apiFetch } from '../lib/supabase'
import { renderPdfToImages } from '../lib/pdfPreview'
import DateField from './DateField'
import DocumentViewer from './DocumentViewer'

const SALUTATIONS = ['Mr', 'Ms', 'Mrs', 'Dr', 'Master', 'Miss']
const LANGUAGES = ['English', 'Hindi', 'Tamil', 'Malayalam', 'Telugu', 'Kannada', 'Arabic', 'Other']
const DRAFT_KEY = 'gowithus_new_customer_draft_v1'

function normalizeStr(v) {
  return String(v || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase()
}

function findDuplicateCustomer(candidate, existingCustomers = [], excludeId = '') {
  const candPass = normalizeStr(candidate.passport_number)
  const candName = normalizeStr(`${candidate.first_name || ''} ${candidate.last_name || ''}`)
  const candDob = normalizeStr(candidate.date_of_birth)

  for (const rec of existingCustomers || []) {
    if (excludeId && rec.id === excludeId) continue
    const recPass = normalizeStr(rec.passport_number)
    if (candPass && recPass && candPass === recPass) {
      return rec
    }
    const recName = normalizeStr(`${rec.first_name || ''} ${rec.last_name || ''}`)
    const recDob = normalizeStr(rec.date_of_birth)
    if (candName && recName && candName === recName) {
      if ((candDob && recDob && candDob === recDob) || (!candDob && !recDob)) {
        return rec
      }
    }
  }
  return null
}

function readDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export default function NewCustomerSection({
  existingCustomers = [],
  editingRecord = null,
  initialFamilyHead = null,
  onBack,
  onSaveCustomer,
  onDraftChange,
}) {
  const isEditing = Boolean(editingRecord?.id)
  const initialDraft = isEditing ? {} : readDraft()
  const seed = editingRecord || initialDraft
  const [customerType, setCustomerType] = useState(seed.customer_type || 'Individual')
  const [title, setTitle] = useState(seed.title || 'Mr')
  const [firstName, setFirstName] = useState(seed.first_name || seed.firstName || '')
  const [lastName, setLastName] = useState(seed.last_name || seed.lastName || '')
  const [companyName, setCompanyName] = useState(seed.company_name || seed.companyName || '')
  const [displayName, setDisplayName] = useState(seed.display_name || seed.displayName || '')
  const [displayNameEdited, setDisplayNameEdited] = useState(Boolean(seed.displayNameEdited))
  const [emailAddress, setEmailAddress] = useState(seed.email_address || seed.emailAddress || '')
  const [workPhone, setWorkPhone] = useState(seed.work_phone || seed.workPhone || '')
  const [phoneNumber, setPhoneNumber] = useState(seed.phone_number || seed.phoneNumber || '')
  const [language, setLanguage] = useState(seed.language || 'English')

  const [activeSubTab, setActiveSubTab] = useState('passport') // 'passport' | 'address' | 'other'

  // Passport Information
  const [passportNumber, setPassportNumber] = useState(seed.passport_number || seed.passportNumber || '')
  const [dateOfBirth, setDateOfBirth] = useState(seed.date_of_birth || seed.dateOfBirth || '')
  const [nationality, setNationality] = useState(seed.nationality || 'India')
  const [issueDate, setIssueDate] = useState(seed.issue_date || seed.issueDate || '')
  const [expiryDate, setExpiryDate] = useState(seed.expiry_date || seed.expiryDate || '')
  const [issueCountry, setIssueCountry] = useState(seed.issue_country || seed.issueCountry || 'India')

  // Address
  const [address, setAddress] = useState(seed.address || '')

  // Other Details
  const [panNumber, setPanNumber] = useState(seed.pan_number || seed.panNumber || '')
  const [gstNumber, setGstNumber] = useState(seed.gst_number || seed.gstNumber || '')
  const [remarks, setRemarks] = useState(seed.remarks || '')
  const [isDomesticNoPassport, setIsDomesticNoPassport] = useState(Boolean(seed.is_domestic))

  // Photo & Passport Document with Scan + Multi-Page + Zoom
  const seedPassportDoc = seed.passport_preview || seed.passportDocDataUrl || ''
  const [passportDocDataUrl, setPassportDocDataUrl] = useState(seedPassportDoc)
  const [passportPreviewImage, setPassportPreviewImage] = useState(
    seed.passportPreviewImage ||
      (seedPassportDoc && seedPassportDoc.startsWith('data:image/') ? seedPassportDoc : '')
  )
  const [passportPages, setPassportPages] = useState(
    Array.isArray(seed.passport_pages) ? seed.passport_pages : []
  )
  const [activePageIndex, setActivePageIndex] = useState(0)
  const [passportDocFileName, setPassportDocFileName] = useState(
    seed.passport_doc_name || seed.passportDocFileName || 'passport.pdf'
  )
  const [isScanningPassport, setIsScanningPassport] = useState(false)
  const [scanError, setScanError] = useState('')
  const [zoom, setZoom] = useState(1)
  const [passportRotation, setPassportRotation] = useState(0)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const [isFileDragOver, setIsFileDragOver] = useState(false)
  const [isPhotoDragOver, setIsPhotoDragOver] = useState(false)
  const dragStartRef = useRef({ x: 0, y: 0 })
  const passportDocInputRef = useRef(null)
  const seedPhoto = seed.passport_photo || seed.photo_url || seed.photoDataUrl || ''
  const [photoDataUrl, setPhotoDataUrl] = useState(seedPhoto)
  const [photoPreviewImage, setPhotoPreviewImage] = useState(
    seed.photoPreviewImage || (seedPhoto && seedPhoto.startsWith('data:image/') ? seedPhoto : '')
  )
  const [photoFileName, setPhotoFileName] = useState(
    seed.photo_name || seed.photoFileName || 'customer-photo.png'
  )
  const [photoPreviewOpen, setPhotoPreviewOpen] = useState(false)
  const photoInputRef = useRef(null)
  const [isVerified, setIsVerified] = useState(false)
  const [verifyMessage, setVerifyMessage] = useState('')
  const [duplicateRecord, setDuplicateRecord] = useState(null)
  const [familyRole, setFamilyRole] = useState(
    seed.familyRole || (initialFamilyHead?.id ? 'Member' : '')
  )
  const [familyHeadId, setFamilyHeadId] = useState(
    seed.familyHeadId || initialFamilyHead?.id || ''
  )
  const [familyHeadName, setFamilyHeadName] = useState(
    seed.familyHeadName || initialFamilyHead?.name || ''
  )
  const [savedPromptHead, setSavedPromptHead] = useState(null)

  useEffect(() => {
    if (!initialFamilyHead?.id || isEditing) return
    setFamilyRole('Member')
    setFamilyHeadId(initialFamilyHead.id)
    setFamilyHeadName(initialFamilyHead.name || '')
  }, [initialFamilyHead, isEditing])

  useEffect(() => {
    if (!editingRecord) return
    setTitle(editingRecord.title || 'Mr')
    setFirstName(editingRecord.first_name || '')
    setLastName(editingRecord.last_name || '')
    setCompanyName(editingRecord.company_name || '')
    setDisplayName(editingRecord.display_name || '')
    setEmailAddress(editingRecord.email_address || '')
    setWorkPhone(editingRecord.work_phone || '')
    setPhoneNumber(editingRecord.phone_number || '')
    setPassportNumber(editingRecord.passport_number || '')
    setDateOfBirth(editingRecord.date_of_birth || '')
    setNationality(editingRecord.nationality || 'India')
    setIssueDate(editingRecord.issue_date || '')
    setExpiryDate(editingRecord.expiry_date || '')
    setIssueCountry(editingRecord.issue_country || 'India')
    setAddress(editingRecord.address || '')
    setPanNumber(editingRecord.pan_number || '')
    setGstNumber(editingRecord.gst_number || '')
    setRemarks(editingRecord.remarks || '')
    const editIsDomestic = Boolean(
      editingRecord.is_domestic ||
        (!editingRecord.passport_number &&
          !editingRecord.passport_preview &&
          !(editingRecord.passport_pages || []).length &&
          (editingRecord.remarks || '').toLowerCase().includes('domestic'))
    )
    setIsDomesticNoPassport(editIsDomestic)
    if (editIsDomestic) {
      setActiveSubTab('other')
    }
    const pDoc = editingRecord.passport_preview || ''
    const savedPages = Array.isArray(editingRecord.passport_pages) ? editingRecord.passport_pages : []
    setPassportDocDataUrl(pDoc)
    setPassportPreviewImage(
      savedPages[0]?.preview_url || (pDoc.startsWith('data:image/') ? pDoc : '')
    )
    setPassportPages(savedPages)
    setActivePageIndex(0)
    setPassportDocFileName(editingRecord.passport_doc_name || 'passport.pdf')
    const pPhoto = editingRecord.passport_photo || editingRecord.photo_url || ''
    setPhotoDataUrl(pPhoto)
    setPhotoPreviewImage(pPhoto.startsWith('data:image/') ? pPhoto : '')
    setPhotoFileName(editingRecord.photo_name || 'customer-photo.png')
    setFamilyRole(editingRecord.familyRole || '')
    setFamilyHeadId(editingRecord.familyHeadId || '')
    setFamilyHeadName(editingRecord.familyHeadName || '')
    setIsVerified(false)
    setVerifyMessage('')
    setDuplicateRecord(null)
    setZoom(1)
    setPassportRotation(0)
    setPan({ x: 0, y: 0 })
  }, [editingRecord])

  useEffect(() => {
    if (isEditing) return
    const hasDraft = Boolean(
      firstName.trim() ||
        lastName.trim() ||
        companyName.trim() ||
        emailAddress.trim() ||
        phoneNumber.trim() ||
        passportNumber.trim() ||
        address.trim() ||
        passportDocDataUrl ||
        passportPreviewImage ||
        photoDataUrl
    )
    onDraftChange?.(hasDraft)
    if (!hasDraft) {
      try {
        localStorage.removeItem(DRAFT_KEY)
      } catch {
        // ignore
      }
      return
    }
    const payload = {
      title,
      firstName,
      lastName,
      companyName,
      displayName,
      displayNameEdited,
      emailAddress,
      workPhone,
      phoneNumber,
      passportNumber,
      dateOfBirth,
      nationality,
      issueDate,
      expiryDate,
      issueCountry,
      address,
      panNumber,
      gstNumber,
      remarks,
      passportDocFileName,
      photoFileName,
      passportDocDataUrl,
      passportPreviewImage,
      photoDataUrl,
      photoPreviewImage,
    }
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(payload))
    } catch {
      try {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({
            ...payload,
            passportDocDataUrl: '',
            passportPreviewImage: '',
            photoDataUrl: '',
            photoPreviewImage: '',
          })
        )
      } catch {
        // ignore quota errors
      }
    }
  }, [
    title,
    firstName,
    lastName,
    companyName,
    displayName,
    displayNameEdited,
    emailAddress,
    workPhone,
    phoneNumber,
    passportNumber,
    dateOfBirth,
    nationality,
    issueDate,
    expiryDate,
    issueCountry,
    address,
    panNumber,
    gstNumber,
    remarks,
    passportDocFileName,
    photoFileName,
    passportDocDataUrl,
    passportPreviewImage,
    photoDataUrl,
    photoPreviewImage,
    onDraftChange,
    isEditing,
  ])

  useEffect(() => {
    if (
      !passportDocDataUrl ||
      passportPreviewImage ||
      passportDocDataUrl.startsWith('data:image/')
    ) {
      return
    }
    let cancelled = false
    const loadPassportPages = async () => {
      try {
        const clientPages = await renderPdfToImages(passportDocDataUrl, 2.0)
        if (!cancelled && clientPages.length > 0) {
          setPassportPages(clientPages)
          setActivePageIndex(0)
          setPassportPreviewImage(clientPages[0].preview_url)
          return
        }
      } catch {
        // fallback to backend scan
      }
      try {
        const blobResp = await fetch(passportDocDataUrl)
        const blob = await blobResp.blob()
        const formData = new FormData()
        formData.append('file', blob, passportDocFileName || 'passport.pdf')
        formData.append('page_index', '0')
        formData.append('rotation', '0')
        formData.append('auto_orient', 'false')
        formData.append('enhance', 'false')
        formData.append('scan_all_pages', 'true')
        const resp = await apiFetch('/api/scan', { method: 'POST', body: formData })
        if (resp.ok && !cancelled) {
          const data = await resp.json()
          const results = Array.isArray(data?.results) ? data.results : []
          if (results.length > 0) {
            setPassportPages(results)
            setActivePageIndex(0)
            if (results[0]?.preview_url) {
              setPassportPreviewImage(results[0].preview_url)
            }
          }
        }
      } catch {
        // ignore preview errors
      }
    }
    loadPassportPages()
    return () => {
      cancelled = true
    }
  }, [passportDocDataUrl, passportPreviewImage, passportDocFileName])

  useEffect(() => {
    if (
      !photoDataUrl ||
      photoPreviewImage ||
      photoDataUrl.startsWith('data:image/')
    ) {
      return
    }
    let cancelled = false
    const loadPreview = async () => {
      try {
        const clientPages = await renderPdfToImages(photoDataUrl, 2.0)
        if (!cancelled && clientPages[0]?.preview_url) {
          setPhotoPreviewImage(clientPages[0].preview_url)
          return
        }
      } catch {
        // fallback to backend scan
      }
      try {
        const blobResp = await fetch(photoDataUrl)
        const blob = await blobResp.blob()
        const formData = new FormData()
        formData.append('file', blob, photoFileName || 'photo.pdf')
        formData.append('page_index', '0')
        formData.append('rotation', '0')
        formData.append('auto_orient', 'false')
        formData.append('enhance', 'false')
        formData.append('scan_all_pages', 'false')
        const resp = await apiFetch('/api/scan', { method: 'POST', body: formData })
        if (resp.ok && !cancelled) {
          const data = await resp.json()
          const preview = data?.results?.[0]?.preview_url
          if (preview) {
            setPhotoPreviewImage(preview)
          }
        }
      } catch {
        // Fallback to embed preview
      }
    }
    loadPreview()
    return () => {
      cancelled = true
    }
  }, [photoDataUrl, photoPreviewImage, photoFileName])

  const syncDisplayName = (nextFirst, nextLast, nextCompany) => {
    if (displayNameEdited) return
    const full = [nextFirst, nextLast].filter(Boolean).join(' ').trim()
    setDisplayName(full || nextCompany || '')
  }

  const processPassportFile = async (inputFiles) => {
    const fileList = Array.isArray(inputFiles)
      ? inputFiles.filter(Boolean)
      : inputFiles && typeof inputFiles.length === 'number'
        ? Array.from(inputFiles).filter(Boolean)
        : inputFiles
          ? [inputFiles]
          : []
    const file = fileList[0]
    if (!file) return
    setPassportDocFileName(
      fileList.length > 1 ? `${file.name} (+${fileList.length - 1})` : file.name || 'passport.pdf'
    )
    setScanError('')
    setIsVerified(false)
    setVerifyMessage('')
    setZoom(1)
    setPassportRotation(0)
    setPan({ x: 0, y: 0 })
    setPassportPages([])
    setActivePageIndex(0)

    // Read primary file as data URL for storage
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPassportDocDataUrl(reader.result)
        if (reader.result.startsWith('data:image/')) {
          setPassportPreviewImage(reader.result)
        }
      }
    }
    reader.readAsDataURL(file)

    // Scan & auto-extract passport details across all files and pages (front + address page)
    setIsScanningPassport(true)
    try {
      const allResults = []
      const allPreviews = []

      for (const f of fileList) {
        const formData = new FormData()
        formData.append('file', f)
        formData.append('page_index', '0')
        formData.append('rotation', '0')
        formData.append('auto_orient', 'true')
        formData.append('enhance', 'true')
        formData.append('scan_all_pages', 'true')

        const resp = await apiFetch('/api/scan', {
          method: 'POST',
          body: formData,
        })
        if (!resp.ok) {
          const err = await resp.json().catch(() => ({}))
          throw new Error(err.detail || `Scan failed (${resp.status})`)
        }
        const data = await resp.json()
        const results = Array.isArray(data?.results) ? data.results : []
        const rawPreviews = Array.isArray(data?.page_previews) ? data.page_previews : []
        allResults.push(...results)
        if (rawPreviews.length > 0) {
          allPreviews.push(...rawPreviews)
        } else {
          for (const r of results) {
            if (r?.preview_url) {
              allPreviews.push({ page_index: allPreviews.length, preview_url: r.preview_url })
            }
          }
        }
      }

      if (allPreviews.length > 0 || allResults.length > 0) {
        const pagesForViewer = allPreviews.length > 0 ? allPreviews : allResults
        setPassportPages(pagesForViewer)
        setActivePageIndex(0)
        if (pagesForViewer[0]?.preview_url) {
          setPassportPreviewImage(pagesForViewer[0].preview_url)
        }

        const mergedFields = {}
        let mergedAddress = ''
        for (const r of allResults) {
          const f = r?.fields || {}
          for (const [k, v] of Object.entries(f)) {
            if (v && !mergedFields[k]) mergedFields[k] = v
          }
          const addr = r?.additional_fields?.address || f.address || ''
          if (addr && (!mergedAddress || addr.length > mergedAddress.length)) {
            mergedAddress = addr
          }
        }

        if (mergedFields.title && SALUTATIONS.includes(mergedFields.title)) {
          setTitle(mergedFields.title)
        }
        if (mergedFields.first_name) setFirstName(mergedFields.first_name)
        if (mergedFields.last_name) setLastName(mergedFields.last_name)
        if (mergedFields.first_name || mergedFields.last_name) {
          syncDisplayName(
            mergedFields.first_name || firstName,
            mergedFields.last_name || lastName,
            companyName
          )
        }
        if (mergedFields.passport_number) setPassportNumber(mergedFields.passport_number)
        if (mergedFields.date_of_birth) setDateOfBirth(mergedFields.date_of_birth)
        if (mergedFields.nationality) setNationality(mergedFields.nationality)
        if (mergedFields.issue_date) setIssueDate(mergedFields.issue_date)
        if (mergedFields.expiry_date) setExpiryDate(mergedFields.expiry_date)
        if (mergedFields.issue_country) setIssueCountry(mergedFields.issue_country)
        if (mergedAddress) setAddress(mergedAddress)

        const dup = findDuplicateCustomer(
          {
            first_name: mergedFields.first_name || firstName,
            last_name: mergedFields.last_name || lastName,
            passport_number: mergedFields.passport_number || passportNumber,
            date_of_birth: mergedFields.date_of_birth || dateOfBirth,
          },
          existingCustomers,
          editingRecord?.id || ''
        )
        if (dup) {
          setDuplicateRecord(dup)
          const dupName = [dup.title, dup.first_name, dup.last_name].filter(Boolean).join(' ')
          setVerifyMessage(
            `Duplicate passport/customer detected: "${dupName}"${
              dup.passport_number ? ` (${dup.passport_number})` : ''
            } already exists. Duplicate cannot be saved.`
          )
        } else {
          setDuplicateRecord(null)
        }
      }
    } catch (err) {
      setScanError(err?.message || 'Could not auto-scan passport; you can still enter details manually.')
    } finally {
      setIsScanningPassport(false)
    }
  }

  const handlePassportDocUpload = (e) => {
    const files = e.target.files
    processPassportFile(files)
  }

  const handleDownloadPassportDoc = () => {
    if (!passportDocDataUrl) return
    const link = document.createElement('a')
    link.href = passportDocDataUrl
    const safeName = (displayName || firstName || 'customer')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
    const ext = passportDocFileName.includes('.') ? passportDocFileName.split('.').pop() : 'pdf'
    link.download = `${safeName || 'customer'}-passport.${ext}`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const processPhotoFile = async (file) => {
    if (!file) return
    setPhotoFileName(file.name || 'customer-photo.png')
    setPhotoPreviewImage('')
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoDataUrl(reader.result)
        if (reader.result.startsWith('data:image/')) {
          setPhotoPreviewImage(reader.result)
        }
      }
    }
    reader.readAsDataURL(file)

    // Render thumbnail/preview for PDF or non-image photo files
    if (!file.type || !file.type.startsWith('image/')) {
      try {
        const formData = new FormData()
        formData.append('file', file)
        formData.append('page_index', '0')
        formData.append('rotation', '0')
        formData.append('auto_orient', 'false')
        formData.append('enhance', 'false')
        formData.append('scan_all_pages', 'false')
        const resp = await apiFetch('/api/scan', { method: 'POST', body: formData })
        if (resp.ok) {
          const data = await resp.json()
          const preview = data?.results?.[0]?.preview_url
          if (preview) {
            setPhotoPreviewImage(preview)
          }
        }
      } catch {
        // Fallback to iframe/icon if preview generation fails
      }
    }
  }

  const handlePhotoUpload = async (e) => {
    await processPhotoFile(e.target.files?.[0])
  }

  const handleDownloadPhoto = () => {
    if (!photoDataUrl) return
    const link = document.createElement('a')
    link.href = photoDataUrl
    const safeName = (displayName || firstName || 'customer')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
    const ext = photoFileName.includes('.') ? photoFileName.split('.').pop() : 'png'
    link.download = `${safeName || 'customer'}-photo.${ext}`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const handleVerify = () => {
    if (!firstName.trim() && !displayName.trim()) {
      setIsVerified(false)
      setVerifyMessage('Please enter First Name before verifying.')
      return
    }
    const dup = findDuplicateCustomer(
      {
        first_name: firstName.trim() || displayName.trim(),
        last_name: lastName.trim(),
        passport_number: passportNumber.trim(),
        date_of_birth: dateOfBirth.trim(),
      },
      existingCustomers,
      editingRecord?.id || ''
    )
    if (dup) {
      setDuplicateRecord(dup)
      setIsVerified(false)
      const dupName = [dup.title, dup.first_name, dup.last_name].filter(Boolean).join(' ')
      setVerifyMessage(
        `Duplicate detected: "${dupName}"${
          dup.passport_number ? ` (${dup.passport_number})` : ''
        } already exists. Duplicate cannot be added.`
      )
      return
    }
    setDuplicateRecord(null)
    setIsVerified(true)
    setVerifyMessage('Details verified! Click Save Customer to submit.')
  }

  const handleReset = () => {
    setTitle('Mr')
    setFirstName('')
    setLastName('')
    setCompanyName('')
    setDisplayName('')
    setDisplayNameEdited(false)
    setEmailAddress('')
    setWorkPhone('')
    setPhoneNumber('')
    setPassportNumber('')
    setDateOfBirth('')
    setNationality('India')
    setIssueDate('')
    setExpiryDate('')
    setIssueCountry('India')
    setAddress('')
    setPanNumber('')
    setGstNumber('')
    setRemarks('')
    setPassportDocDataUrl('')
    setPassportPreviewImage('')
    setPassportPages([])
    setActivePageIndex(0)
    setPassportDocFileName('passport.pdf')
    setScanError('')
    setZoom(1)
    setPassportRotation(0)
    setPan({ x: 0, y: 0 })
    setPhotoDataUrl('')
    setPhotoPreviewImage('')
    setPhotoFileName('customer-photo.png')
    setPhotoPreviewOpen(false)
    setIsVerified(false)
    setVerifyMessage('')
    setDuplicateRecord(null)
    setFamilyRole('')
    setFamilyHeadId('')
    setFamilyHeadName('')
    setActiveSubTab('passport')
    if (passportDocInputRef.current) passportDocInputRef.current.value = ''
    if (photoInputRef.current) photoInputRef.current.value = ''
    try {
      localStorage.removeItem(DRAFT_KEY)
    } catch {
      // ignore
    }
    onDraftChange?.(false)
  }

  const buildRecord = () => {
    const finalFirst = (firstName.trim() || displayName.trim()).toUpperCase()
    const finalLast = lastName.trim().toUpperCase()
    const id =
      editingRecord?.id ||
      `cust-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const fullName = [title, finalFirst, finalLast].filter(Boolean).join(' ').trim()
    return {
      ...(editingRecord || {}),
      id,
      customer_type: customerType,
      title: title || '',
      first_name: finalFirst,
      last_name: finalLast,
      display_name: displayName.trim() || fullName,
      company_name: companyName.trim(),
      email_address: emailAddress.trim(),
      work_phone: workPhone.trim(),
      phone_number: phoneNumber.trim(),
      language,
      passport_number: passportNumber.trim().toUpperCase(),
      date_of_birth: dateOfBirth.trim(),
      nationality: nationality.trim(),
      issue_date: issueDate.trim(),
      expiry_date: expiryDate.trim(),
      issue_country: issueCountry.trim(),
      address: address.trim(),
      pan_number: panNumber.trim().toUpperCase(),
      gst_number: gstNumber.trim().toUpperCase(),
      remarks: remarks.trim(),
      is_domestic: isDomesticNoPassport,
      familyRole: familyRole || '',
      familyHeadId: familyRole === 'Head' ? id : familyHeadId || '',
      familyHeadName:
        familyRole === 'Head'
          ? [finalFirst, finalLast].filter(Boolean).join(' ').trim()
          : familyHeadName || '',
      photo_url: photoDataUrl,
      passport_photo: photoDataUrl,
      photo_name: photoFileName,
      passport_preview: passportDocDataUrl || passportPreviewImage,
      passport_pages: passportPages
        .filter((p) => p?.preview_url)
        .map((p, idx) => ({ page_index: p.page_index ?? idx, preview_url: p.preview_url })),
      passport_doc_name: passportDocDataUrl || passportPreviewImage ? passportDocFileName : '',
      created_at: new Date().toISOString(),
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!firstName.trim() && !displayName.trim()) return
    if (!isVerified) {
      setVerifyMessage('Please click Verify first to confirm the details before saving.')
      return
    }

    const dup = findDuplicateCustomer(
      {
        first_name: firstName.trim() || displayName.trim(),
        last_name: lastName.trim(),
        passport_number: passportNumber.trim(),
        date_of_birth: dateOfBirth.trim(),
      },
      existingCustomers,
      editingRecord?.id || ''
    )
    if (dup) {
      setDuplicateRecord(dup)
      setIsVerified(false)
      const dupName = [dup.title, dup.first_name, dup.last_name].filter(Boolean).join(' ')
      setVerifyMessage(
        `Duplicate detected: "${dupName}"${
          dup.passport_number ? ` (${dup.passport_number})` : ''
        } already exists. Duplicate cannot be saved.`
      )
      return
    }

    const newRecord = buildRecord()
    if (isEditing) {
      onSaveCustomer?.(newRecord, { isEdit: true })
      return
    }
    const headId =
      newRecord.familyHeadId && newRecord.familyHeadId !== newRecord.id
        ? newRecord.familyHeadId
        : newRecord.id
    const headName =
      newRecord.familyHeadId && newRecord.familyHeadId !== newRecord.id && newRecord.familyHeadName
        ? newRecord.familyHeadName
        : [newRecord.first_name, newRecord.last_name].filter(Boolean).join(' ').trim()

    if (!newRecord.familyRole) {
      newRecord.familyRole = 'Head'
      newRecord.familyHeadId = newRecord.id
      newRecord.familyHeadName = headName
    }

    try {
      localStorage.removeItem(DRAFT_KEY)
    } catch {
      // ignore
    }
    onDraftChange?.(false)
    onSaveCustomer?.(newRecord, { stayOnPage: true })
    setSavedPromptHead({
      id: headId,
      name: headName,
      savedName: [newRecord.title, newRecord.first_name, newRecord.last_name]
        .filter(Boolean)
        .join(' ')
        .trim(),
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Customers</span>
            </button>
          )}
          <h2 className="text-lg font-bold text-slate-900">
            {isEditing ? 'Edit Customer' : 'New Customer'}
          </h2>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* LEFT: Passport Upload + Zoomable Multi-Page Passport View */}
          <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-3 lg:col-span-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold text-slate-800">Passport View</h3>
                {passportPages.length > 1 && (
                  <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                    <button
                      type="button"
                      onClick={() => {
                        const prev = (activePageIndex - 1 + passportPages.length) % passportPages.length
                        setActivePageIndex(prev)
                        if (passportPages[prev]?.preview_url) {
                          setPassportPreviewImage(passportPages[prev].preview_url)
                        }
                        setZoom(1)
                        setPan({ x: 0, y: 0 })
                      }}
                      className="rounded p-0.5 hover:bg-slate-100"
                      title="Previous Page"
                    >
                      <ChevronLeft className="h-3 w-3" />
                    </button>
                    <span>
                      {activePageIndex + 1}/{passportPages.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = (activePageIndex + 1) % passportPages.length
                        setActivePageIndex(next)
                        if (passportPages[next]?.preview_url) {
                          setPassportPreviewImage(passportPages[next].preview_url)
                        }
                        setZoom(1)
                        setPan({ x: 0, y: 0 })
                      }}
                      className="rounded p-0.5 hover:bg-slate-100"
                      title="Next Page"
                    >
                      <ChevronRight className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {(passportPreviewImage ||
                  (passportDocDataUrl && passportDocDataUrl.startsWith('data:image/'))) && (
                  <div className="mr-1 inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1 py-0.5 text-[11px]">
                    {zoom > 1 && (
                      <span
                        className="inline-flex items-center px-1 text-[#2474E5]"
                        title="Drag image to move"
                      >
                        <Move className="h-3 w-3" />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setZoom((z) => {
                          const next = Math.max(0.5, Number((z - 0.25).toFixed(2)))
                          if (next <= 1) setPan({ x: 0, y: 0 })
                          return next
                        })
                      }
                      className="rounded p-0.5 text-slate-600 hover:bg-slate-100"
                      title="Zoom Out"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-[34px] text-center text-[10px] font-semibold text-slate-700">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.25).toFixed(2))))}
                      className="rounded p-0.5 text-slate-600 hover:bg-slate-100"
                      title="Zoom In"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setZoom(1)
                        setPassportRotation(0)
                        setPan({ x: 0, y: 0 })
                      }}
                      className="rounded p-0.5 text-slate-600 hover:bg-slate-100"
                      title="Reset Zoom & Rotation"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                    <span className="mx-0.5 h-3.5 w-px bg-slate-200" />
                    <button
                      type="button"
                      onClick={() => setPassportRotation((r) => (r - 90 + 360) % 360)}
                      className="rounded p-0.5 text-slate-600 hover:bg-slate-100"
                      title="Rotate Left 90°"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPassportRotation((r) => (r + 90) % 360)}
                      className="rounded p-0.5 text-slate-600 hover:bg-slate-100"
                      title="Rotate Right 90°"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                    {passportPages.length > 0 && (
                      <>
                        <span className="mx-0.5 h-3.5 w-px bg-slate-200" />
                        <button
                          type="button"
                          disabled={passportPages.length <= 1}
                          onClick={() => {
                            const prev =
                              (activePageIndex - 1 + passportPages.length) % passportPages.length
                            setActivePageIndex(prev)
                            if (passportPages[prev]?.preview_url) {
                              setPassportPreviewImage(passportPages[prev].preview_url)
                            }
                            setZoom(1)
                            setPan({ x: 0, y: 0 })
                          }}
                          className="rounded p-0.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                          title="Previous Page"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[30px] text-center text-[10px] font-semibold text-slate-700">
                          {activePageIndex + 1}/{passportPages.length}
                        </span>
                        <button
                          type="button"
                          disabled={passportPages.length <= 1}
                          onClick={() => {
                            const next = (activePageIndex + 1) % passportPages.length
                            setActivePageIndex(next)
                            if (passportPages[next]?.preview_url) {
                              setPassportPreviewImage(passportPages[next].preview_url)
                            }
                            setZoom(1)
                            setPan({ x: 0, y: 0 })
                          }}
                          className="rounded p-0.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                          title="Next Page"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                )}

                <input
                  ref={passportDocInputRef}
                  type="file"
                  multiple
                  accept="*/*"
                  onChange={handlePassportDocUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => passportDocInputRef.current?.click()}
                  disabled={isScanningPassport}
                  className="inline-flex items-center gap-1 rounded-md bg-[#2474E5] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {isScanningPassport ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <UploadCloud className="h-3 w-3" />
                  )}
                  <span>
                    {isScanningPassport
                      ? 'Scanning...'
                      : passportDocDataUrl || passportPreviewImage
                        ? 'Change'
                        : 'Scan & Upload Passport'}
                  </span>
                </button>
                {(passportDocDataUrl || passportPreviewImage) && (
                  <button
                    type="button"
                    onClick={() => {
                      setPassportDocDataUrl('')
                      setPassportPreviewImage('')
                      setPassportPages([])
                      setActivePageIndex(0)
                      setScanError('')
                      setZoom(1)
                      setPassportRotation(0)
                      setPan({ x: 0, y: 0 })
                    }}
                    className="inline-flex items-center rounded-md border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50"
                    title="Remove Passport"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Passport Preview Viewport */}
            <div
              onDragOver={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setIsFileDragOver(true)
              }}
              onDragLeave={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setIsFileDragOver(false)
              }}
              onDrop={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setIsFileDragOver(false)
                const droppedFiles = e.dataTransfer?.files
                if (droppedFiles && droppedFiles.length > 0) {
                  processPassportFile(droppedFiles)
                }
              }}
              onWheel={(e) => {
                if (
                  !(
                    passportPages[activePageIndex]?.preview_url ||
                    passportPreviewImage ||
                    (passportDocDataUrl && passportDocDataUrl.startsWith('data:image/'))
                  )
                ) {
                  return
                }
                e.preventDefault()
                const delta = e.deltaY < 0 ? 0.2 : -0.2
                setZoom((z) => {
                  const next = Math.min(3.5, Math.max(0.5, Number((z + delta).toFixed(2))))
                  if (next <= 1) setPan({ x: 0, y: 0 })
                  return next
                })
              }}
              onMouseDown={(e) => {
                if (zoom <= 1) return
                setIsDragging(true)
                dragStartRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y }
              }}
              onMouseMove={(e) => {
                if (!isDragging || zoom <= 1) return
                setPan({
                  x: e.clientX - dragStartRef.current.x,
                  y: e.clientY - dragStartRef.current.y,
                })
              }}
              onMouseUp={() => setIsDragging(false)}
              onMouseLeave={() => setIsDragging(false)}
              className={`relative flex h-[340px] w-full items-center justify-center overflow-hidden rounded-lg border-2 border-dashed select-none transition ${
                isFileDragOver
                  ? 'border-[#2474E5] bg-blue-50/70'
                  : 'border-slate-300 bg-white'
              } ${
                zoom > 1
                  ? isDragging
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                  : passportPages[activePageIndex]?.preview_url ||
                      passportPreviewImage ||
                      (passportDocDataUrl && passportDocDataUrl.startsWith('data:image/'))
                    ? 'cursor-zoom-in'
                    : ''
              }`}
            >
              {isScanningPassport && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/80 text-xs font-semibold text-[#2474E5]">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <span>Scanning &amp; extracting passport details...</span>
                </div>
              )}
              {passportPages[activePageIndex]?.preview_url ||
              passportPreviewImage ||
              (passportDocDataUrl &&
                (passportDocDataUrl.startsWith('data:image/') ||
                  /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(passportDocDataUrl))) ? (
                <img
                  src={
                    passportPages[activePageIndex]?.preview_url ||
                    passportPreviewImage ||
                    passportDocDataUrl
                  }
                  alt="Passport Preview"
                  draggable={false}
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${passportRotation}deg)`,
                    transition: isDragging ? 'none' : 'transform 120ms ease-out',
                  }}
                  className="max-h-full max-w-full object-contain"
                />
              ) : passportDocDataUrl &&
                (passportDocDataUrl.startsWith('data:application/pdf') ||
                  /\.pdf(\?|$)/i.test(passportDocDataUrl) ||
                  /\.pdf$/i.test(passportDocFileName || '')) ? (
                <iframe
                  src={`${passportDocDataUrl}#toolbar=0&navpanes=0`}
                  title="Passport PDF Preview"
                  className="h-full w-full rounded bg-white"
                />
              ) : passportDocDataUrl ? (
                <iframe
                  src={passportDocDataUrl}
                  title={passportDocFileName || 'Document Preview'}
                  className="h-full w-full rounded bg-white"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => passportDocInputRef.current?.click()}
                  className="flex flex-col items-center gap-2 px-6 py-8 text-center text-slate-400 transition hover:text-[#2474E5]"
                >
                  <UploadCloud className="h-9 w-9" />
                  <span className="text-xs font-semibold text-slate-600">
                    Drag &amp; drop or click &ldquo;Scan &amp; Upload Passport&rdquo;
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Auto-fills Passport &amp; Address details for side-by-side verification
                  </span>
                </button>
              )}

              {passportPages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      const prev = (activePageIndex - 1 + passportPages.length) % passportPages.length
                      setActivePageIndex(prev)
                      if (passportPages[prev]?.preview_url) {
                        setPassportPreviewImage(passportPages[prev].preview_url)
                      }
                      setZoom(1)
                      setPan({ x: 0, y: 0 })
                    }}
                    className="absolute left-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-slate-700 shadow-md transition hover:bg-[#2474E5] hover:text-white"
                    title="Previous Page"
                    aria-label="Previous Page"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      const next = (activePageIndex + 1) % passportPages.length
                      setActivePageIndex(next)
                      if (passportPages[next]?.preview_url) {
                        setPassportPreviewImage(passportPages[next].preview_url)
                      }
                      setZoom(1)
                      setPan({ x: 0, y: 0 })
                    }}
                    className="absolute right-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-slate-700 shadow-md transition hover:bg-[#2474E5] hover:text-white"
                    title="Next Page"
                    aria-label="Next Page"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <div className="absolute bottom-2.5 left-1/2 z-10 -translate-x-1/2 rounded-full border border-slate-200 bg-white/95 px-3 py-0.5 text-[11px] font-semibold text-slate-700 shadow-sm">
                    Page {activePageIndex + 1} / {passportPages.length}
                  </div>
                </>
              )}
            </div>

            {scanError && (
              <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                {scanError}
              </p>
            )}

            {/* Compact Photo Upload under Passport View */}
            <div
              onDragOver={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setIsPhotoDragOver(true)
              }}
              onDragLeave={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setIsPhotoDragOver(false)
              }}
              onDrop={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setIsPhotoDragOver(false)
                const droppedFile = e.dataTransfer?.files?.[0]
                if (droppedFile) {
                  processPhotoFile(droppedFile)
                }
              }}
              className={`mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 transition ${
                isPhotoDragOver
                  ? 'border-[#2474E5] bg-blue-50/70'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  onClick={() => (photoDataUrl ? setPhotoPreviewOpen(true) : photoInputRef.current?.click())}
                  style={{ width: '2cm', height: '2cm' }}
                  className={`flex shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-dashed bg-slate-50/60 ${
                    isPhotoDragOver
                      ? 'border-[#2474E5] bg-blue-50'
                      : 'border-slate-300 hover:border-[#2474E5]'
                  }`}
                  title={photoDataUrl ? 'Click to view photo' : 'Click or drag & drop photo'}
                >
                  {photoPreviewImage ||
                  (photoDataUrl &&
                    (photoDataUrl.startsWith('data:image/') ||
                      /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(photoDataUrl))) ? (
                    <img
                      src={photoPreviewImage || photoDataUrl}
                      alt="Customer"
                      className="h-full w-full object-cover"
                    />
                  ) : photoDataUrl && photoDataUrl.startsWith('data:application/pdf') ? (
                    <embed
                      src={`${photoDataUrl}#toolbar=0&navpanes=0&scrollbar=0`}
                      type="application/pdf"
                      className="pointer-events-none h-full w-full"
                    />
                  ) : photoDataUrl ? (
                    <FileText className="h-4 w-4 text-[#2474E5]" />
                  ) : (
                    <Camera className="h-4 w-4 text-slate-400" />
                  )}
                </div>
                <div>
                  <span className="text-xs font-bold text-slate-700">Photo</span>
                  <p className="max-w-[230px] truncate text-[11px] text-slate-500">
                    {photoDataUrl ? photoFileName : 'Drag & drop or upload person photo'}
                  </p>
                </div>
              </div>

              <input
                ref={photoInputRef}
                type="file"
                accept="*/*"
                onChange={handlePhotoUpload}
                className="hidden"
              />

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <UploadCloud className="h-3 w-3" />
                  <span>{photoDataUrl ? 'Change' : 'Upload Photo'}</span>
                </button>
                {photoDataUrl && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPhotoPreviewOpen(true)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2474E5] hover:bg-blue-50"
                      title="View Photo"
                    >
                      <Eye className="h-3 w-3" />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoDataUrl('')
                        setPhotoPreviewImage('')
                      }}
                      className="inline-flex items-center rounded-md border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50"
                      title="Remove Photo"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT: Customer & Passport Details */}
          <div className="flex flex-col justify-start space-y-3 lg:col-span-7">

            {/* Basic Information */}
            <div className="space-y-2">
              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  Primary Contact
                </label>
                <div className="grid grid-cols-1 gap-2 sm:col-span-9 sm:grid-cols-3">
                  <select
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  >
                    {SALUTATIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => {
                      setFirstName(e.target.value)
                      syncDisplayName(e.target.value, lastName, companyName)
                    }}
                    placeholder="First Name *"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => {
                      setLastName(e.target.value)
                      syncDisplayName(firstName, e.target.value, companyName)
                    }}
                    placeholder="Last Name"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  Company Name
                </label>
                <div className="sm:col-span-9">
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => {
                      setCompanyName(e.target.value)
                      syncDisplayName(firstName, lastName, e.target.value)
                    }}
                    placeholder="Company name (optional)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  Email Address
                </label>
                <div className="relative sm:col-span-9">
                  <Mail className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="email"
                    value={emailAddress}
                    onChange={(e) => setEmailAddress(e.target.value)}
                    placeholder="customer@example.com"
                    className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  Phone
                </label>
                <div className="sm:col-span-9">
                  <div className="flex overflow-hidden rounded-lg border border-slate-300 bg-white focus-within:border-[#2474E5]">
                    <span className="border-r border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-medium text-slate-500">
                      +91
                    </span>
                    <input
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="Mobile"
                      className="w-full px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Sub-Tabs: Passport Information | Address | Other Details */}
            <div className="border-b border-slate-200 pt-1">
          <div className="flex flex-wrap gap-6 text-xs font-semibold">
            {!isDomesticNoPassport && (
            <button
              type="button"
              onClick={() => setActiveSubTab('passport')}
              className={`border-b-2 pb-2.5 transition ${
                activeSubTab === 'passport'
                  ? 'border-[#2474E5] text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Passport Information
            </button>
            )}
            <button
              type="button"
              onClick={() => setActiveSubTab('address')}
              className={`border-b-2 pb-2.5 transition ${
                activeSubTab === 'address'
                  ? 'border-[#2474E5] text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Address
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('other')}
              className={`border-b-2 pb-2.5 transition ${
                activeSubTab === 'other'
                  ? 'border-[#2474E5] text-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Other Details
            </button>
          </div>
        </div>

        {/* Tab Body */}
        <div className="mt-4 min-h-[185px] space-y-3">
          {activeSubTab === 'passport' && (
            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Passport Number
                </label>
                <input
                  type="text"
                  value={passportNumber}
                  onChange={(e) => setPassportNumber(e.target.value.toUpperCase())}
                  placeholder="Passport Number"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#2474E5] focus:outline-none"
                />
              </div>

              <DateField
                label="Date of Birth"
                value={dateOfBirth}
                onChange={setDateOfBirth}
                verified={isVerified}
              />

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Nationality
                </label>
                <input
                  type="text"
                  value={nationality}
                  onChange={(e) => setNationality(e.target.value)}
                  placeholder="India"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2474E5] focus:outline-none"
                />
              </div>

              <DateField
                label="Issue Date"
                value={issueDate}
                onChange={setIssueDate}
                verified={isVerified}
              />

              <DateField
                label="Expiry Date"
                value={expiryDate}
                onChange={setExpiryDate}
                verified={isVerified}
              />

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Issue Country
                </label>
                <input
                  type="text"
                  value={issueCountry}
                  onChange={(e) => setIssueCountry(e.target.value)}
                  placeholder="India"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#2474E5] focus:outline-none"
                />
              </div>
            </div>
          )}

          {activeSubTab === 'address' && (
            <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-12">
              <label className="pt-2 text-xs font-medium text-slate-600 sm:col-span-3">
                Full Address
              </label>
              <div className="sm:col-span-9">
                <textarea
                  rows={3}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, City, State, Postal Code..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                />
              </div>
            </div>
          )}

          {activeSubTab === 'other' && (
            <>
              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  PAN
                </label>
                <div className="sm:col-span-9">
                  <input
                    type="text"
                    value={panNumber}
                    onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                    placeholder="e.g. ABCDE1234F"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  GSTIN
                </label>
                <div className="sm:col-span-9">
                  <input
                    type="text"
                    value={gstNumber}
                    onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                    placeholder="Optional GSTIN"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 items-start gap-2 sm:grid-cols-12">
                <label className="pt-2 text-xs font-medium text-slate-600 sm:col-span-3">
                  Remarks
                </label>
                <div className="sm:col-span-9">
                  <textarea
                    rows={2}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Internal notes..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                </div>
              </div>
            </>
          )}
        </div>

        {familyHeadId && familyHeadName && (
          <div className="mt-3 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
            <span>
              Adding family member under <strong>{familyHeadName}</strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setFamilyRole('')
                setFamilyHeadId('')
                setFamilyHeadName('')
              }}
              className="text-[11px] font-semibold text-emerald-700 hover:underline"
            >
              Clear
            </button>
          </div>
        )}

        {/* Footer Actions */}
        {verifyMessage && (
          <div
            className={`mt-3 rounded-lg px-3 py-1.5 text-xs font-medium ${
              duplicateRecord
                ? 'border border-red-200 bg-red-50 text-red-700'
                : isVerified
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            {verifyMessage}
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2.5 border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={handleVerify}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${
              isVerified
                ? 'border border-emerald-300 bg-emerald-50 text-emerald-700'
                : 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{isVerified ? 'Verified' : 'Verify'}</span>
          </button>
          <button
            type="submit"
            disabled={Boolean(duplicateRecord)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            <span>{isEditing ? 'Update Customer' : 'Save Customer'}</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
          {onBack && (
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem(DRAFT_KEY)
                } catch {
                  // ignore
                }
                onDraftChange?.(false)
                onBack()
              }}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          )}
        </div>
          </div>
        </div>
      </form>

      {photoPreviewOpen && photoDataUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          onClick={() => setPhotoPreviewOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
              <h4 className="text-sm font-bold text-slate-800">
                Person Photo {photoFileName ? `— ${photoFileName}` : ''}
              </h4>
              <button
                type="button"
                onClick={() => setPhotoPreviewOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <DocumentViewer
              url={photoPreviewImage || photoDataUrl}
              title={photoFileName || 'Customer Photo'}
              filename={photoFileName || 'customer-photo'}
              heightClass="h-[62vh]"
            />
          </div>
        </div>
      )}

      {savedPromptHead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Customer Saved Successfully
                </h4>
                <p className="mt-1 text-xs text-slate-600">
                  Do you want to add a family member for{' '}
                  <strong>{savedPromptHead.savedName || savedPromptHead.name}</strong>?
                </p>
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSavedPromptHead(null)
                  onBack?.()
                }}
                className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                No, Done
              </button>
              <button
                type="button"
                onClick={() => {
                  const head = savedPromptHead
                  setSavedPromptHead(null)
                  handleReset()
                  setFamilyRole('Member')
                  setFamilyHeadId(head.id)
                  setFamilyHeadName(head.name)
                }}
                className="rounded-lg bg-[#2474E5] px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                + Add Family Member
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
