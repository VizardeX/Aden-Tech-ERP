import { useState } from 'react'
import AppLayout from '../../components/AppLayout'
import './CurrencyRevaluation.css'
import { authenticatedFetch } from '../../services/authService';

type CurrencyRevaluationScreenProps = {
    userName?: string
    onLogout?: () => void
    onNavigationChange?: (navigation: string) => void
}

interface Items {
    label: string;
    value: string | number;
}

interface RevaluationResponse {
    journalEntryId: string;
    accountsRevaluedCount: number;
    totalUnrealizedGain: number;
    totalUnrealizedLoss: number;
    netAdjustment: number;
}

export default function CurrencyRevaluation({ userName, onLogout, onNavigationChange }: CurrencyRevaluationScreenProps) {
    const [loading, setLoading] = useState<boolean>(false);
    const [showCards, setShowCards] = useState<boolean>(false);
    const [statsData, setStatsData] = useState<Items[]>([]);
    const [lastJournalEntryId, setLastJournalEntryId] = useState<string | null>(null);
    const [narration, setNarration] = useState<string>('');
    const [selectedPeriod, setSelectedPeriod] = useState({
        label: '',
        period: '',
    });
    const EMPTY_GUID = '00000000-0000-0000-0000-000000000000';

    const fetchTotals = async (revaluationDate: string, narration: string) => {
        try {
            setLoading(true);

            const response = await authenticatedFetch('/api/v1/Currencies/revaluation/execute', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    revaluationDate,
                    narration,
                }),
            });

            console.log('Response:', response);

            if (!response.ok) {
                const errorText = await response.text().catch(() => '');
                throw new Error(`Request failed with status ${response.status}: ${errorText}`);
            }

            const data: RevaluationResponse = await response.json();
            console.log('Fetched data:', data);

            const hasJournalEntry = Boolean(data.journalEntryId && data.journalEntryId !== EMPTY_GUID);
            setLastJournalEntryId(hasJournalEntry ? data.journalEntryId : null);

            setStatsData([
                { label: 'إجمالي الربح (total profit)', value: data.totalUnrealizedGain ?? 0 },
                { label: 'إجمالي العمليات (total transactions)', value: data.accountsRevaluedCount ?? 0 },
                { label: 'إجمالي الخسارة (total loss)', value: data.totalUnrealizedLoss ?? 0 },
                { label: 'الصافي (net adjustment)', value: data.netAdjustment ?? 0 },
            ]);

            return data;
        } catch (error) {
            console.error('Error fetching report data:', error);
            return null;
        } finally {
            setLoading(false);
        }
    };

    const handleDisplay = async () => {
        if (!selectedPeriod.period) {
            alert('الرجاء اختيار التاريخ أولاً');
            return;
        }

        setShowCards(true);
        await fetchTotals(selectedPeriod.period, narration.trim() || 'Currency revaluation');
        console.log("for period:", selectedPeriod);
    };

    const generateYears = (numberOfYears = 5) => {
        const now = new Date();
        const currentYear = now.getFullYear();
        const nowIso = now.toISOString();
        const yearsList = [];

        for (let i = 0; i < numberOfYears; i++) {
            const year = currentYear - i;

            yearsList.push({
                label: `${year}`,
                period: i === 0 ? nowIso : `${year}-01-01T00:00:00.000Z`,
            });
        }

        return yearsList;
    };
    const Years = generateYears(5);


    const handleClear = () => {
        setSelectedPeriod({
            label: '',
            period: '',
        });
        setNarration('');
        setLastJournalEntryId(null);
        setStatsData([]);
        setShowCards(false);
    };


    return (
        <AppLayout userName={userName} onLogout={onLogout} onNavigationChange={onNavigationChange}>
            <div className="currency-revaluation-screen">
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        handleDisplay();
                    }}
                    className="report-filter-form"
                >
                    <div className="filter-field-group">
                        <label className="filter-label">الى تاريخ :</label>
                        <select
                            className="period-select"
                            value={selectedPeriod.label}
                            onChange={(e) => {
                                const chosenLabel = e.target.value;
                                const foundPeriod = Years.find(item => item.label === chosenLabel);

                                if (foundPeriod) {
                                    setSelectedPeriod(foundPeriod);
                                }
                            }}
                        >
                            <option value="" disabled>اختر التاريخ</option>
                            {Years.map((item, index) => (
                                <option key={index} value={item.label}>
                                    {item.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    
                    <div className="filter-field-group">
                        <label className="filter-label" htmlFor="narration-input">البيان (Narration) :</label>
                        <input
                            id="narration-input"
                            type="text"
                            className="narration-input"
                            value={narration}
                            onChange={(e) => setNarration(e.target.value)}
                            placeholder="أدخل بيان إعادة التقييم"
                        />
                    </div>

                    <div className="filter-actions">
                        
                        <button type="submit" className="btn-display" disabled={loading}>
                            تنفيذ
                        </button>

                        <button type="button" onClick={handleClear} className="btn-clear">
                            تصفية
                        </button>
                    </div>
                </form>

                {showCards && (
                    <div className="stats-cards-container">
                        {statsData.map((stat, index) => (
                            <div key={index} className="stat-card">
                                <span className="stat-label">{stat.label}</span>
                                <span className="stat-value">
                                    {loading ? <span className="stat-loading">جاري التحميل...</span> : stat.value}
                                </span>
                            </div>
                        ))}
                    </div>
                )}

                
                {showCards && !loading && lastJournalEntryId && (
                    <div className="journal-entry-info">
                        رقم القيد المحاسبي: <span>{lastJournalEntryId}</span>
                    </div>
                )}
            </div>

        </AppLayout>
    )
}