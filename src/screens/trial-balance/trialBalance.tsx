import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import ExcelJS from 'exceljs'
import AppLayout from '../../components/AppLayout'
import { authenticatedFetch } from '../../services/authService'
import { showError } from '../../services/sweetAlert'
import excelIcon from '../../assets/excel icon.png'
import './trialBalance.css'

type TrialBalanceScreenProps = {
  userName?: string
  onLogout?: () => void
  onNavigationChange?: (navigation: string) => void
}

type TrialBalanceRow = {
  accountCode: string
  accountNameEn: string
  accountNameAr: string
  totalDebit: number
  totalCredit: number
  netBalance: number
}

const trialBalanceUrl = '/api/v1/ledger/trial-balance'
const pageSize = 10

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function getErrorText(responseText: string, status: number) {
  const fallback = `تعذر جلب ميزان المراجعة (${status}).`
  if (!responseText.trim()) return fallback

  try {
    const body: unknown = JSON.parse(responseText)
    if (isRecord(body) && typeof body.message === 'string') {
      return body.message.trim() || fallback
    }
  } catch {
    return responseText.trim()
  }

  return fallback
}

function TrialBalanceScreen({ userName, onLogout, onNavigationChange }: TrialBalanceScreenProps) {
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [rows, setRows] = useState<TrialBalanceRow[]>([])
  const [grandTotalDebit, setGrandTotalDebit] = useState(0)
  const [grandTotalCredit, setGrandTotalCredit] = useState(0)
  const [pageNumber, setPageNumber] = useState(1)
  const [isLoading, setIsLoading] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)

  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const paginatedRows = useMemo(() => {
    const startIndex = (pageNumber - 1) * pageSize
    return rows.slice(startIndex, startIndex + pageSize)
  }, [pageNumber, rows])

  useEffect(() => {
    setPageNumber((currentPage) => Math.min(currentPage, totalPages))
  }, [totalPages])

  const searchTrialBalance = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!fromDate || !toDate) {
      showError('يرجى إدخال تاريخ البداية وتاريخ النهاية.')
      return
    }
    if (toDate < fromDate) {
      showError('يجب أن يكون تاريخ النهاية بعد تاريخ البداية.')
      return
    }

    setIsLoading(true)
    try {
      const query = new URLSearchParams({
        fromDate: new Date(`${fromDate}T00:00:00.000Z`).toISOString(),
        toDate: new Date(`${toDate}T00:00:00.000Z`).toISOString(),
      })
      const response = await authenticatedFetch(`${trialBalanceUrl}?${query.toString()}`, {
        headers: { Accept: 'application/json' },
      })

      if (!response.ok) {
        throw new Error(getErrorText(await response.text(), response.status))
      }

      const body: unknown = await response.json()
      if (!isRecord(body) || !Array.isArray(body.rows)) {
        throw new Error('تنسيق بيانات ميزان المراجعة غير صالح.')
      }

      const parsedRows = body.rows.filter(isRecord).map((row) => ({
        accountCode: typeof row.accountCode === 'string' ? row.accountCode : '',
        accountNameEn: typeof row.accountNameEn === 'string' ? row.accountNameEn : '',
        accountNameAr: typeof row.accountNameAr === 'string' ? row.accountNameAr : '',
        totalDebit: typeof row.totalDebit === 'number' ? row.totalDebit : 0,
        totalCredit: typeof row.totalCredit === 'number' ? row.totalCredit : 0,
        netBalance: typeof row.netBalance === 'number' ? row.netBalance : 0,
      }))

      setRows(parsedRows)
      setGrandTotalDebit(typeof body.grandTotalDebit === 'number' ? body.grandTotalDebit : 0)
      setGrandTotalCredit(typeof body.grandTotalCredit === 'number' ? body.grandTotalCredit : 0)
      setPageNumber(1)
      setHasSearched(true)
    } catch (requestError) {
      showError(requestError instanceof Error ? requestError.message : 'تعذر جلب ميزان المراجعة.')
    } finally {
      setIsLoading(false)
    }
  }

  const exportToExcel = async () => {
    if (rows.length === 0) {
      showError('لا توجد بيانات لتصديرها.')
      return
    }

    try {
      const workbook = new ExcelJS.Workbook()
      workbook.creator = 'Aden Tech ERP'
      workbook.created = new Date()

      const worksheet = workbook.addWorksheet('ميزان المراجعة')
      worksheet.views = [{ rightToLeft: true }]
      worksheet.columns = [
        { header: 'رمز الحساب', key: 'accountCode', width: 18 },
        { header: 'اسم الحساب (إنجليزي)', key: 'accountNameEn', width: 28 },
        { header: 'اسم الحساب (عربي)', key: 'accountNameAr', width: 28 },
        { header: 'إجمالي المدين', key: 'totalDebit', width: 18 },
        { header: 'إجمالي الدائن', key: 'totalCredit', width: 18 },
        { header: 'الرصيد الصافي', key: 'netBalance', width: 18 },
      ]

      rows.forEach((row) => worksheet.addRow(row))
      worksheet.addRow([])
      worksheet.addRow(['إجمالي المدين', '', '', grandTotalDebit, '', ''])
      worksheet.addRow(['إجمالي الدائن', '', '', '', grandTotalCredit, ''])

      const headerRow = worksheet.getRow(1)
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF184678' },
      }
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' }
      headerRow.height = 24

      worksheet.eachRow((row, rowNumber) => {
        if (rowNumber > 1) {
          row.alignment = { vertical: 'middle', horizontal: 'right' }
        }
      })

      worksheet.getColumn(4).numFmt = '#,##0.00'
      worksheet.getColumn(5).numFmt = '#,##0.00'
      worksheet.getColumn(6).numFmt = '#,##0.00'
      worksheet.autoFilter = {
        from: 'A1',
        to: `F${rows.length + 1}`,
      }

      const buffer = await workbook.xlsx.writeBuffer()
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `trial-balance-${fromDate}-to-${toDate}.xlsx`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (requestError) {
      showError(requestError instanceof Error ? requestError.message : 'تعذر تصدير ميزان المراجعة.')
    }
  }

  return (
    <AppLayout
      userName={userName}
      activeNavigation="ميزان المراجعة"
      onNavigationChange={onNavigationChange}
      onLogout={onLogout}
    >
      <section className="trial-balance-screen" aria-labelledby="trial-balance-title">
        <header className="trial-balance-header">
          <div>
            <span className="trial-balance-eyebrow">النظام المالي</span>
            <h1 id="trial-balance-title">ميزان المراجعة</h1>
            <p>حدد فترة التقرير لعرض أرصدة الحسابات والمدين والدائن.</p>
          </div>
        </header>

        <section className="trial-balance-card" aria-labelledby="trial-balance-search-title">
          <div className="trial-balance-card-heading">
            <div>
              <span>الفترة</span>
              <h2 id="trial-balance-search-title">بحث ميزان المراجعة</h2>
            </div>
          </div>

          <form className="trial-balance-fields" onSubmit={searchTrialBalance}>
            <label>
              من تاريخ
              <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
            </label>
            <label>
              إلى تاريخ
              <input type="date" value={toDate} min={fromDate} onChange={(event) => setToDate(event.target.value)} />
            </label>
            <button type="submit" disabled={isLoading}>
              {isLoading ? 'جارٍ البحث...' : 'بحث'}
            </button>
          </form>
        </section>

        {hasSearched && (
          <section className="trial-balance-card" aria-labelledby="trial-balance-results-title">
            <div className="trial-balance-card-heading">
              <div>
                <span>النتائج</span>
                <h2 id="trial-balance-results-title">تفاصيل الحسابات</h2>
              </div>
              <div className="trial-balance-results-actions">
                <span className="trial-balance-row-count">{rows.length} حساب</span>
                <button type="button" className="trial-balance-export-button" onClick={() => void exportToExcel()}>
                  تصدير إلى ملف Excel
                  <img src={excelIcon} alt="" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="trial-balance-table-wrapper">
              <table className="trial-balance-table">
                <thead>
                  <tr>
                    <th>رمز الحساب</th>
                    <th>اسم الحساب (إنجليزي)</th>
                    <th>اسم الحساب (عربي)</th>
                    <th>إجمالي المدين</th>
                    <th>إجمالي الدائن</th>
                    <th>الرصيد الصافي</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.map((row, index) => (
                    <tr key={`${row.accountCode}-${index}`}>
                      <td>{row.accountCode}</td>
                      <td>{row.accountNameEn}</td>
                      <td>{row.accountNameAr}</td>
                      <td>{row.totalDebit.toFixed(2)}</td>
                      <td>{row.totalCredit.toFixed(2)}</td>
                      <td>{row.netBalance.toFixed(2)}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td className="trial-balance-empty" colSpan={6}>لا توجد بيانات للفترة المحددة.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {rows.length > 0 && (
              <div className="trial-balance-pagination">
                <span>
                  صفحة {pageNumber} من {totalPages} (الحد الأقصى {pageSize} صفوف)
                </span>
                <div>
                  <button type="button" disabled={pageNumber <= 1} onClick={() => setPageNumber((page) => page - 1)}>
                    السابق
                  </button>
                  <span>{pageNumber}</span>
                  <button type="button" disabled={pageNumber >= totalPages} onClick={() => setPageNumber((page) => page + 1)}>
                    التالي
                  </button>
                </div>
              </div>
            )}

            <div className="trial-balance-totals" aria-label="إجمالي ميزان المراجعة">
              <span>إجمالي المدين: <strong>{grandTotalDebit.toFixed(2)}</strong></span>
              <span>إجمالي الدائن: <strong>{grandTotalCredit.toFixed(2)}</strong></span>
            </div>
          </section>
        )}
      </section>
    </AppLayout>
  )
}

export default TrialBalanceScreen