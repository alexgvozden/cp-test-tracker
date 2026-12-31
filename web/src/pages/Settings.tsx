import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorText } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { CURRENCY_LABELS, formatMoney, parseMoney } from '../lib/format';

interface SettingsPerson {
  id: number;
  name: string;
  role: string;
  hourlyRateCents: number;
}

interface SettingsData {
  studio: { id: number; name: string; currency: string; weekStart: number; timezone: string; paymentTermsDays: number };
  people: SettingsPerson[];
  canEdit: boolean;
}

export function Settings() {
  const { refresh } = useAuth();
  const [data, setData] = useState<SettingsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [studioName, setStudioName] = useState('');
  const [currency, setCurrency] = useState('GBP');
  const [weekStart, setWeekStart] = useState(1);
  const [paymentTermsDays, setPaymentTermsDays] = useState('14');
  const [rates, setRates] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await api.get<SettingsData>('/settings');
      setData(res);
      setStudioName(res.studio.name);
      setCurrency(res.studio.currency);
      setWeekStart(res.studio.weekStart);
      setPaymentTermsDays(String(res.studio.paymentTermsDays));
      const r: Record<number, string> = {};
      for (const p of res.people) r[p.id] = (p.hourlyRateCents / 100).toFixed(2);
      setRates(r);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!data) return;
    setError(null);
    setOk(null);
    const terms = Number(paymentTermsDays);
    if (!Number.isInteger(terms) || terms < 0 || terms > 120) {
      setError('Enter payment terms in whole days, between 0 and 120.');
      return;
    }
    const parsedRates: { userId: number; hourlyRateCents: number }[] = [];
    for (const p of data.people) {
      const cents = parseMoney(rates[p.id] ?? '');
      if (cents === null) {
        setError(`Enter a valid hourly rate for ${p.name}, such as 65 or 65.50.`);
        return;
      }
      parsedRates.push({ userId: p.id, hourlyRateCents: cents });
    }
    setBusy(true);
    try {
      await api.patch('/settings', {
        studioName,
        currency,
        weekStart,
        paymentTermsDays: terms,
        rates: parsedRates,
      });
      await refresh();
      await load();
      setOk('Settings saved.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="muted">Loading settings…</p>;
  if (!data) {
    return (
      <div className="error-box" role="alert">
        {error ?? 'We could not load the settings.'}
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="eyebrow">Settings</div>
          <h1>Studio settings</h1>
          <p className="sub">
            {data.canEdit
              ? 'Hourly rates, currency and the day your week starts.'
              : 'Only the studio owner can change these. Here is what applies to you.'}
          </p>
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}
      {ok && (
        <div className="ok-box" role="status">
          {ok}
        </div>
      )}

      <form onSubmit={save} className="stack">
        <section className="card">
          <h2>Studio</h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="st-name">Studio name</label>
              <input id="st-name" value={studioName} onChange={(e) => setStudioName(e.target.value)} disabled={!data.canEdit} required maxLength={120} />
            </div>
            <div className="field">
              <label htmlFor="st-currency">Currency</label>
              <select id="st-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={!data.canEdit}>
                {Object.entries(CURRENCY_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="st-week">Week starts on</label>
              <select id="st-week" value={weekStart} onChange={(e) => setWeekStart(Number(e.target.value))} disabled={!data.canEdit}>
                <option value={1}>Monday</option>
                <option value={0}>Sunday</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="st-terms">Payment terms (days)</label>
              <input
                id="st-terms"
                type="number"
                min={0}
                max={120}
                step={1}
                value={paymentTermsDays}
                onChange={(e) => setPaymentTermsDays(e.target.value)}
                disabled={!data.canEdit}
                required
              />
            </div>
          </div>
          <p className="small muted mt-16">
            Invoices already sent keep the currency and due date they were made with. New invoices use the studio
            currency and these payment terms.
          </p>
        </section>

        <section className="card">
          <h2>Hourly rates</h2>
          <p className="small muted mb-12">
            Each entry is valued in whole cents at the hourly rate on the day the time was logged. Changing a rate here
            only affects time logged from now on.
          </p>
          <div className="form-grid">
            {data.people.map((p) => (
              <div className="field" key={p.id}>
                <label htmlFor={`st-rate-${p.id}`}>
                  {p.name}
                  {p.role === 'owner' ? ' (owner)' : ''} · {currency}/hour
                </label>
                <input
                  id={`st-rate-${p.id}`}
                  value={rates[p.id] ?? ''}
                  onChange={(e) => setRates((r) => ({ ...r, [p.id]: e.target.value }))}
                  disabled={!data.canEdit}
                  inputMode="decimal"
                />
                {!data.canEdit && (
                  <span className="small muted">Your rate: {formatMoney(p.hourlyRateCents, currency)} per hour</span>
                )}
              </div>
            ))}
          </div>
        </section>

        {data.canEdit && (
          <div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        )}
      </form>
      <p className="small muted">Times are shown in the studio timezone ({data.studio.timezone.replace('_', ' ')}).</p>
    </div>
  );
}
