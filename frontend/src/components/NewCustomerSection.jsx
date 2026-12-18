import { useRef, useState } from 'react'
import {
  ArrowLeft,
  Camera,
  Check,
  Download,
  FileText,
  Mail,
  Trash2,
  UploadCloud,
} from 'lucide-react'
import DateField from './DateField'

const SALUTATIONS = ['Mr', 'Ms', 'Mrs', 'Dr', 'Master', 'Miss']
const LANGUAGES = ['English', 'Hindi', 'Tamil', 'Malayalam', 'Telugu', 'Kannada', 'Arabic', 'Other']

export default function NewCustomerSection({
  onBack,
  onSaveCustomer,
  onOpenPassportScanner,
}) {
  const [customerType, setCustomerType] = useState('Individual')
  const [title, setTitle] = useState('Mr')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [displayNameEdited, setDisplayNameEdited] = useState(false)
  const [emailAddress, setEmailAddress] = useState('')
  const [workPhone, setWorkPhone] = useState('')
  const [phoneNumber, setPhoneNumber] = useState('')
  const [language, setLanguage] = useState('English')

  const [activeSubTab, setActiveSubTab] = useState('passport') // 'passport' | 'address' | 'other'

  // Passport Information
  const [passportNumber, setPassportNumber] = useState('')
  const [dateOfBirth, setDateOfBirth] = useState('')
  const [nationality, setNationality] = useState('India')
  const [issueDate, setIssueDate] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [issueCountry, setIssueCountry] = useState('India')

  // Address
  const [address, setAddress] = useState('')

  // Other Details
  const [panNumber, setPanNumber] = useState('')
  const [gstNumber, setGstNumber] = useState('')
  const [remarks, setRemarks] = useState('')

  // Photo with Download option
  const [photoDataUrl, setPhotoDataUrl] = useState('')
  const [photoFileName, setPhotoFileName] = useState('customer-photo.png')
  const photoInputRef = useRef(null)

  const syncDisplayName = (nextFirst, nextLast, nextCompany) => {
    if (displayNameEdited) return
    const full = [nextFirst, nextLast].filter(Boolean).join(' ').trim()
    setDisplayName(full || nextCompany || '')
  }

  const handlePhotoUpload = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setPhotoFileName(file.name || 'customer-photo.png')
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoDataUrl(reader.result)
      }
    }
    reader.readAsDataURL(file)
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

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!firstName.trim() && !displayName.trim()) return

    const finalFirst = (firstName.trim() || displayName.trim()).toUpperCase()
    const finalLast = lastName.trim().toUpperCase()

    const newRecord = {
      id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      customer_type: customerType,
      title: title || '',
      first_name: finalFirst,
      last_name: finalLast,
      display_name: displayName.trim() || [title, finalFirst, finalLast].filter(Boolean).join(' '),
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
      photo_url: photoDataUrl,
      passport_photo: photoDataUrl,
      photo_name: photoFileName,
      created_at: new Date().toISOString(),
    }

    onSaveCustomer?.(newRecord)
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
          <h2 className="text-lg font-bold text-slate-900">New Customer</h2>
        </div>
      </div>

      {/* Prefill banner */}
      {onOpenPassportScanner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/70 px-4 py-2.5 text-xs text-slate-700">
          <div className="flex items-center gap-2">
            <UploadCloud className="h-4 w-4 text-[#2474E5]" />
            <span>
              Prefill Customer details automatically by scanning a Passport document.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenPassportScanner}
            className="font-semibold text-[#2474E5] hover:underline"
          >
            Scan Passport &rsaquo;
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Basic Information (Zoho-style horizontal rows) */}
          <div className="space-y-4 lg:col-span-8">
            <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
              <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                Customer Type
              </label>
              <div className="flex items-center gap-5 sm:col-span-9">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                  <input
                    type="radio"
                    name="customerType"
                    value="Business"
                    checked={customerType === 'Business'}
                    onChange={() => setCustomerType('Business')}
                    className="h-3.5 w-3.5 accent-[#2474E5]"
                  />
                  <span>Business</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                  <input
                    type="radio"
                    name="customerType"
                    value="Individual"
                    checked={customerType === 'Individual'}
                    onChange={() => setCustomerType('Individual')}
                    className="h-3.5 w-3.5 accent-[#2474E5]"
                  />
                  <span>Individual</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
              <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                Primary Contact
              </label>
              <div className="grid grid-cols-1 gap-2 sm:col-span-9 sm:grid-cols-3">
                <select
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                >
                  {SALUTATIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={firstName}
                  onChange={(e) => {
                    setFirstName(e.target.value)
                    syncDisplayName(e.target.value, lastName, companyName)
                  }}
                  placeholder="First Name"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                />
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => {
                    setLastName(e.target.value)
                    syncDisplayName(firstName, e.target.value, companyName)
                  }}
                  placeholder="Last Name"
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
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
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
              <label className="text-xs font-medium text-red-600 sm:col-span-3">
                Display Name *
              </label>
              <div className="sm:col-span-9">
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => {
                    setDisplayNameEdited(true)
                    setDisplayName(e.target.value)
                  }}
                  placeholder="Display name"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
              <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                Email Address
              </label>
              <div className="relative sm:col-span-9">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  value={emailAddress}
                  onChange={(e) => setEmailAddress(e.target.value)}
                  placeholder="customer@example.com"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
              <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                Phone
              </label>
              <div className="grid grid-cols-1 gap-2 sm:col-span-9 sm:grid-cols-2">
                <div className="flex overflow-hidden rounded-lg border border-slate-300 bg-white focus-within:border-[#2474E5]">
                  <span className="border-r border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-500">
                    +91
                  </span>
                  <input
                    type="tel"
                    value={workPhone}
                    onChange={(e) => setWorkPhone(e.target.value)}
                    placeholder="Work Phone"
                    className="w-full px-3 py-2 text-xs text-slate-800 focus:outline-none"
                  />
                </div>
                <div className="flex overflow-hidden rounded-lg border border-slate-300 bg-white focus-within:border-[#2474E5]">
                  <span className="border-r border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-500">
                    +91
                  </span>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="Mobile"
                    className="w-full px-3 py-2 text-xs text-slate-800 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
              <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                Customer Language
              </label>
              <div className="sm:col-span-9">
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Right: Customer / Passport Photo Card with Download Option */}
          <div className="lg:col-span-4">
            <div className="flex h-full flex-col items-center justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4 text-center">
              <div className="w-full">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  Customer Photo
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Upload passport-size or profile photo
                </p>
              </div>

              <div className="my-4 flex h-40 w-36 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-white">
                {photoDataUrl ? (
                  photoDataUrl.startsWith('data:image/') ||
                  /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(photoDataUrl) ? (
                    <img
                      src={photoDataUrl}
                      alt="Customer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 px-2 text-[#2474E5]">
                      <FileText className="h-8 w-8" />
                      <span className="max-w-full truncate text-[11px] font-medium text-slate-700">
                        {photoFileName || 'Document'}
                      </span>
                    </div>
                  )
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-slate-400">
                    <Camera className="h-7 w-7" />
                    <span className="text-[11px] font-medium">No Photo</span>
                  </div>
                )}
              </div>

              <input
                ref={photoInputRef}
                type="file"
                accept="*/*"
                onChange={handlePhotoUpload}
                className="hidden"
              />

              <div className="flex w-full flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>{photoDataUrl ? 'Change' : 'Upload Photo'}</span>
                </button>

                {photoDataUrl && (
                  <>
                    <button
                      type="button"
                      onClick={handleDownloadPhoto}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhotoDataUrl('')}
                      className="inline-flex items-center rounded-lg border border-red-200 bg-white p-1.5 text-red-600 transition hover:bg-red-50"
                      title="Remove photo"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Sub-Tabs: Passport Information | Address | Other Details */}
        <div className="mt-8 border-b border-slate-200">
          <div className="flex flex-wrap gap-6 text-xs font-semibold">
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
        <div className="mt-5 max-w-3xl space-y-4">
          {activeSubTab === 'passport' && (
            <>
              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  Passport Number
                </label>
                <div className="sm:col-span-9">
                  <input
                    type="text"
                    value={passportNumber}
                    onChange={(e) => setPassportNumber(e.target.value.toUpperCase())}
                    placeholder="e.g. X5762989"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  Date of Birth
                </label>
                <div className="sm:col-span-9">
                  <DateField
                    value={dateOfBirth}
                    onChange={setDateOfBirth}
                    placeholder="DD/MM/YYYY"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  Nationality
                </label>
                <div className="sm:col-span-9">
                  <input
                    type="text"
                    value={nationality}
                    onChange={(e) => setNationality(e.target.value)}
                    placeholder="India"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  Issue Date
                </label>
                <div className="sm:col-span-9">
                  <DateField
                    value={issueDate}
                    onChange={setIssueDate}
                    placeholder="DD/MM/YYYY"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  Expiry Date
                </label>
                <div className="sm:col-span-9">
                  <DateField
                    value={expiryDate}
                    onChange={setExpiryDate}
                    placeholder="DD/MM/YYYY"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-12">
                <label className="text-xs font-medium text-slate-600 sm:col-span-3">
                  Issue Country
                </label>
                <div className="sm:col-span-9">
                  <input
                    type="text"
                    value={issueCountry}
                    onChange={(e) => setIssueCountry(e.target.value)}
                    placeholder="India"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                </div>
              </div>
            </>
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

        {/* Footer Actions */}
        <div className="mt-8 flex items-center gap-3 border-t border-slate-200 pt-4">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-blue-700"
          >
            <Check className="h-3.5 w-3.5" />
            <span>Save Customer</span>
          </button>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
