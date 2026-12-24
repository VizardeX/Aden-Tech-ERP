import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import AppLayout from '../../components/AppLayout'
import { authenticatedFetch } from '../../services/authService'
import './JournalEntryScreen.css'

type JournalEntryScreenProps = {
  userName?: string
  onLogout?: () => void
  onNavigationChange?: (navigation: string) => void
}

type Account = {
  id: string
  accountCode: string
  accountNameAr: string
  accountNameEn: string
  children?: unknown[]
}

type Currency = {
  code: string
  nameAr: string
  nameEn: string
}

type JournalLine = {
  id: string
  accountId: string
  accountLabel: string
  currencyCode: string
  txnDebit: number
  txnCredit: number
  memo?: string
}

type LineForm = {
  accountId: string
  currencyCode: string
  txnDebit: string
  txnCredit: string
  memo: string
}

const accountsUrl = '/api/v1/finance/Accounts/tree'
const currenciesUrl = '/api/v1/Currencies/All'
const journalEntryUrl = '/api/v1/ledger/JournalEntry'
const linePageSize = 8

const emptyLineForm: LineForm = {
  accountId: '',
  currencyCode: '',
  txnDebit: '0',
  txnCredit: '0',
  memo: '',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function getAccount(record: Record<string, unknown>): Account | null {
  if (typeof record.id !== 'string') {
    return null
  }

  return {
    id: record.id,
    accountCode: typeof record.accountCode === 'string' ? record.accountCode : '',
    accountNameAr: typeof record.accountNameAr === 'string' ? record.accountNameAr : '',
    accountNameEn: typeof record.accountNameEn === 'string' ? record.accountNameEn : '',
    children: Array.isArray(record.children) ? record.children : [],
  }
}

function flattenAccounts(accountList: unknown[]): Account[] {
  return accountList.flatMap((item) => {
    if (!isRecord(item)) {
      return []
    }

    const account = getAccount(item)
    if (!account) {
      return []
    }

    return [account, ...flattenAccounts(account.children || [])]
  })
}

function getAccountLabel(account: Account) {
  return [account.accountCode, account.accountNameAr || account.accountNameEn]
    .filter(Boolean)
    .join(' - ')
}

function getErrorText(responseText: string, status: number) {
  return responseText || `تعذر ترحيل القيد (${status}).`
}

function getDecimalParts(value: number) {
  const normalized = value.toString()
  const [coefficient, exponentText = '0'] = normalized.toLowerCase().split('e')
  const exponent = Number(exponentText)
  const sign = coefficient.startsWith('-') ? -1n : 1n
  const unsigned = coefficient.replace(/^[+-]/, '')
  const [whole, fraction = ''] = unsigned.split('.')
  const digits = `${whole}${fraction}`
  const scale = fraction.length - exponent

  if (scale <= 0) {
    return { coefficient: BigInt(digits) * 10n ** BigInt(-scale) * sign, scale: 0 }
  }

  return { coefficient: BigInt(digits) * sign, scale }
}

function isBalanced(lines: JournalLine[]) {
  const parts = lines.flatMap((line) => [
    getDecimalParts(line.txnDebit),
    getDecimalParts(line.txnCredit),
  ])
  const scale = Math.max(0, ...parts.map((part) => part.scale))
  const total = parts.reduce((sum, part, index) => {
    const amount = part.coefficient * 10n ** BigInt(scale - part.scale)
    return sum + (index % 2 === 0 ? amount : -amount)
  }, 0n)

  return total === 0n
}

function JournalEntryScreen({ userName, onLogout, onNavigationChange }: JournalEntryScreenProps) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [currencies, setCurrencies] = useState<Currency[]>([])
  const [isLoadingLists, setIsLoadingLists] = useState(true)
  const [listError, setListError] = useState('')
  const [postingDate, setPostingDate] = useState('')
  const [voucherNumber, setVoucherNumber] = useState('')
  const [narration, setNarration] = useState('')
  const [lines, setLines] = useState<JournalLine[]>([])
  const [lineForm, setLineForm] = useState<LineForm>(emptyLineForm)
  const [lineError, setLineError] = useState('')
  const [isLineModalOpen, setIsLineModalOpen] = useState(false)
  const [editingLineId, setEditingLineId] = useState<string | null>(null)
  const [linePageNumber, setLinePageNumber] = useState(1)
  const [postError, setPostError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [isPosting, setIsPosting] = useState(false)

  useEffect(() => {
    const loadLists = async () => {
      try {
        const [accountsResponse, currenciesResponse] = await Promise.all([
          authenticatedFetch(accountsUrl, { headers: { Accept: 'application/json' } }),
          authenticatedFetch(currenciesUrl, { headers: { Accept: 'application/json' } }),
        ])

        if (!accountsResponse.ok) {
          throw new Error(`تعذر تحميل الحسابات (${accountsResponse.status}).`)
        }
        if (!currenciesResponse.ok) {
          throw new Error(`تعذر تحميل العملات (${currenciesResponse.status}).`)
        }

        const accountBody: unknown = await accountsResponse.json()
        const currencyBody: unknown = await currenciesResponse.json()
        if (!Array.isArray(accountBody) || !Array.isArray(currencyBody)) {
          throw new Error('تنسيق بيانات الحسابات أو العملات غير صالح.')
        }

        setAccounts(flattenAccounts(accountBody))
        setCurrencies(currencyBody.filter(isRecord).map((currency) => ({
          code: typeof currency.code === 'string' ? currency.code : '',
          nameAr: typeof currency.nameAr === 'string' ? currency.nameAr : '',
          nameEn: typeof currency.nameEn === 'string' ? currency.nameEn : '',
        })).filter((currency) => currency.code))
      } catch (requestError) {
        setListError(requestError instanceof Error ? requestError.message : 'تعذر تحميل بيانات القيد.')
      } finally {
        setIsLoadingLists(false)
      }
    }

    void loadLists()
  }, [])

  const totals = useMemo(() => lines.reduce((currentTotals, line) => ({
    debit: currentTotals.debit + line.txnDebit,
    credit: currentTotals.credit + line.txnCredit,
  }), { debit: 0, credit: 0 }), [lines])

  const lineTotalPages = Math.max(1, Math.ceil(lines.length / linePageSize))
  const paginatedLines = useMemo(() => {
    const startIndex = (linePageNumber - 1) * linePageSize
    return lines.slice(startIndex, startIndex + linePageSize)
  }, [lines, linePageNumber])

  useEffect(() => {
    setLinePageNumber((currentPage) => Math.min(currentPage, lineTotalPages))
  }, [lineTotalPages])

  const openAddLineModal = () => {
    setEditingLineId(null)
    setLineForm(emptyLineForm)
    setLineError('')
    setIsLineModalOpen(true)
  }

  const openEditLineModal = (line: JournalLine) => {
    setEditingLineId(line.id)
    setLineForm({
      accountId: line.accountId,
      currencyCode: line.currencyCode,
      txnDebit: line.txnDebit.toString(),
      txnCredit: line.txnCredit.toString(),
      memo: line.memo || '',
    })
    setLineError('')
    setIsLineModalOpen(true)
  }

  const closeLineModal = () => {
    setIsLineModalOpen(false)
    setEditingLineId(null)
    setLineForm(emptyLineForm)
    setLineError('')
  }

  const saveLine = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLineError('')

    const account = accounts.find((candidate) => candidate.id === lineForm.accountId)
    const txnDebit = Number(lineForm.txnDebit)
    const txnCredit = Number(lineForm.txnCredit)

    if (!account || !lineForm.currencyCode) {
      setLineError('يرجى اختيار الحساب والعملة.')
      return
    }
    if (!Number.isFinite(txnDebit) || !Number.isFinite(txnCredit) || txnDebit < 0 || txnCredit < 0) {
      setLineError('يجب أن تكون قيم المدين والدائن أرقاماً موجبة.')
      return
    }
    if (txnDebit === 0 && txnCredit === 0) {
      setLineError('يجب إدخال قيمة مدين أو دائن.')
      return
    }

    if (editingLineId) {
      setLines((currentLines) => currentLines.map((line) => (
        line.id === editingLineId
          ? {
            ...line,
            accountId: account.id,
            accountLabel: getAccountLabel(account),
            currencyCode: lineForm.currencyCode,
            txnDebit,
            txnCredit,
            memo: lineForm.memo.trim() || undefined,
          }
          : line
      )))
    } else {
      setLines((currentLines) => [
        ...currentLines,
        {
          id: crypto.randomUUID(),
          accountId: account.id,
          accountLabel: getAccountLabel(account),
          currencyCode: lineForm.currencyCode,
          txnDebit,
          txnCredit,
          memo: lineForm.memo.trim() || undefined,
        },
      ])
      setLinePageNumber(Math.ceil((lines.length + 1) / linePageSize))
    }

    closeLineModal()
  }

  const removeLine = (lineId: string) => {
    setLines((currentLines) => currentLines.filter((candidate) => candidate.id !== lineId))
  }

  const lineModal = isLineModalOpen && (
    <div className="journal-line-modal-overlay" role="presentation" onMouseDown={closeLineModal}>
      <section
        className="journal-line-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="journal-line-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="journal-line-modal-heading">
          <h2 id="journal-line-modal-title">{editingLineId ? 'تعديل السطر' : 'إضافة سطر جديد'}</h2>
          <button type="button" aria-label="إغلاق" onClick={closeLineModal}>×</button>
        </div>
        <form className="journal-line-form" onSubmit={saveLine}>
          <label>
            الحساب
            <select value={lineForm.accountId} onChange={(event) => setLineForm({ ...lineForm, accountId: event.target.value })}>
              <option value="">اختر الحساب</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>{getAccountLabel(account)}</option>
              ))}
            </select>
          </label>
          <label>
            العملة
            <select value={lineForm.currencyCode} onChange={(event) => setLineForm({ ...lineForm, currencyCode: event.target.value })}>
              <option value="">اختر العملة</option>
              {currencies.map((currency) => (
                <option key={currency.code} value={currency.code}>{currency.code} - {currency.nameAr || currency.nameEn}</option>
              ))}
            </select>
          </label>
          <label>
            مدين المعاملة
            <input type="number" min="0" step="0.01" value={lineForm.txnDebit} onChange={(event) => setLineForm({ ...lineForm, txnDebit: event.target.value })} />
          </label>
          <label>
            دائن المعاملة
            <input type="number" min="0" step="0.01" value={lineForm.txnCredit} onChange={(event) => setLineForm({ ...lineForm, txnCredit: event.target.value })} />
          </label>
          <label className="journal-line-memo">
            البيان (اختياري)
            <input value={lineForm.memo} onChange={(event) => setLineForm({ ...lineForm, memo: event.target.value })} />
          </label>
          {lineError && <p className="journal-entry-message journal-entry-error journal-line-modal-error" role="alert">{lineError}</p>}
          <div className="journal-line-modal-actions">
            <button type="button" className="journal-line-cancel-button" onClick={closeLineModal}>إلغاء</button>
            <button className="journal-add-line-button" type="submit">{editingLineId ? 'حفظ التعديل' : 'إضافة السطر'}</button>
          </div>
        </form>
      </section>
    </div>
  )

  const postJournal = async () => {
    setPostError('')
    setSuccessMessage('')

    if (!postingDate || !voucherNumber.trim() || !narration.trim()) {
      setPostError('يرجى إدخال رقم القيد وتاريخ الترحيل والشرح.')
      return
    }
    if (lines.length === 0) {
      setPostError('يرجى إضافة سطر واحد على الأقل.')
      return
    }
    if (!isBalanced(lines)) {
      setPostError('لا يمكن ترحيل القيد لأن مجموع المدين لا يساوي مجموع الدائن.')
      return
    }

    setIsPosting(true)
    try {
      const response = await authenticatedFetch(journalEntryUrl, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          postingDate: new Date(`${postingDate}T00:00:00.000Z`).toISOString(),
          voucherNumber: voucherNumber.trim(),
          narration: narration.trim(),
          lines: lines.map(({ accountId, currencyCode, txnDebit, txnCredit, memo }) => ({
            accountId,
            currencyCode,
            txnDebit,
            txnCredit,
            ...(memo ? { memo } : {}),
          })),
        }),
      })

      if (!response.ok) {
        const responseText = await response.text()
        throw new Error(getErrorText(responseText, response.status))
      }

      setSuccessMessage('تم ترحيل القيد بنجاح.')
    } catch (requestError) {
      setPostError(requestError instanceof Error ? requestError.message : 'تعذر ترحيل القيد.')
    } finally {
      setIsPosting(false)
    }
  }

  return (
    <AppLayout
      userName={userName}
      activeNavigation="القيد اليومي"
      onNavigationChange={onNavigationChange}
      onLogout={onLogout}
    >
      <section className="journal-entry-screen" aria-labelledby="journal-entry-title">
        <header className="journal-entry-header">
          <div>
            <span className="journal-entry-eyebrow">النظام المالي</span>
            <h1 id="journal-entry-title">إنشاء قيد يومية</h1>
            <p>أدخل بيانات القيد وأضف خطوط المدين والدائن ثم قم بترحيله.</p>
          </div>
        </header>

        <section className="journal-entry-card" aria-labelledby="journal-voucher-title">
          <div className="journal-entry-card-heading">
            <div>
              <span>بيانات القيد</span>
              <h2 id="journal-voucher-title">معلومات القيد</h2>
            </div>
          </div>

          <div className="journal-entry-fields">
            <label>
              رقم القيد
              <input value={voucherNumber} onChange={(event) => setVoucherNumber(event.target.value)} />
            </label>
            <label>
              تاريخ الترحيل
              <input type="date" value={postingDate} onChange={(event) => setPostingDate(event.target.value)} />
            </label>
            <label className="journal-entry-narration">
              الشرح
              <textarea value={narration} onChange={(event) => setNarration(event.target.value)} />
            </label>
          </div>
        </section>

        <section className="journal-entry-card" aria-labelledby="journal-lines-title">
          <div className="journal-entry-card-heading journal-lines-heading">
            <div>
              <span>تفاصيل القيد</span>
              <h2 id="journal-lines-title">خطوط القيد</h2>
            </div>
            <div className="journal-lines-heading-actions">
              <span className="journal-lines-count">{lines.length} سطر</span>
              <button
                className="journal-open-line-modal-button"
                type="button"
                disabled={isLoadingLists || Boolean(listError)}
                onClick={openAddLineModal}
              >
                إضافة سطر
              </button>
            </div>
          </div>

          {listError && <p className="journal-entry-message journal-entry-error" role="alert">{listError}</p>}
          {isLoadingLists && <p className="journal-entry-message">جارٍ تحميل الحسابات والعملات...</p>}

          <div className="journal-lines-table-wrapper">
            <table className="journal-lines-table">
              <thead>
                <tr>
                  <th>الحساب</th>
                  <th>العملة</th>
                  <th>مدين المعاملة</th>
                  <th>دائن المعاملة</th>
                  <th>البيان</th>
                  <th aria-label="إجراء" />
                </tr>
              </thead>
              <tbody>
                {paginatedLines.map((line) => (
                  <tr key={line.id}>
                    <td>{line.accountLabel}</td>
                    <td>{line.currencyCode}</td>
                    <td>{line.txnDebit.toFixed(2)}</td>
                    <td>{line.txnCredit.toFixed(2)}</td>
                    <td>{line.memo || '—'}</td>
                    <td className="journal-line-actions">
                      <button
                        className="journal-edit-line-button"
                        type="button"
                        aria-label="تعديل السطر"
                        onClick={() => openEditLineModal(line)}
                      >
                        تعديل
                      </button>
                      <button
                        className="journal-remove-line-button"
                        type="button"
                        aria-label="حذف السطر"
                        onClick={() => removeLine(line.id)}
                      >
                        حذف
                      </button>
                    </td>
                  </tr>
                ))}
                {lines.length === 0 && (
                  <tr>
                    <td className="journal-lines-empty" colSpan={6}>لم تتم إضافة خطوط بعد.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {lines.length > 0 && (
            <div className="journal-pagination-bar">
              <span className="journal-pagination-info">
                صفحة {linePageNumber} من {lineTotalPages} (الحد الأقصى {linePageSize} صفوف)
              </span>
              <div className="journal-pagination-controls">
                <button
                  type="button"
                  disabled={linePageNumber <= 1}
                  onClick={() => setLinePageNumber((currentPage) => currentPage - 1)}
                >
                  السابق
                </button>
                <span>{linePageNumber}</span>
                <button
                  type="button"
                  disabled={linePageNumber >= lineTotalPages}
                  onClick={() => setLinePageNumber((currentPage) => currentPage + 1)}
                >
                  التالي
                </button>
              </div>
            </div>
          )}

          <div className="journal-totals" aria-label="إجمالي القيد">
            <span>إجمالي المدين: <strong>{totals.debit.toFixed(2)}</strong></span>
            <span>إجمالي الدائن: <strong>{totals.credit.toFixed(2)}</strong></span>
            <span>الفرق: <strong>{(totals.debit - totals.credit).toFixed(2)}</strong></span>
          </div>
        </section>

        {postError && <p className="journal-entry-message journal-entry-error" role="alert">{postError}</p>}
        {successMessage && <p className="journal-entry-message journal-entry-success" role="status">{successMessage}</p>}

        <div className="journal-entry-actions">
          <button className="journal-save-draft-button" type="button">حفظ كمسودة</button>
          <button className="journal-post-button" type="button" disabled={isPosting} onClick={() => void postJournal()}>
            {isPosting ? 'جارٍ الترحيل...' : 'ترحيل القيد'}
          </button>
        </div>
      </section>
      {lineModal}
    </AppLayout>
  )
}

export default JournalEntryScreen
