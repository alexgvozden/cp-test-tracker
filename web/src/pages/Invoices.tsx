import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errorText } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatMinutes, formatMoney, formatMonth } from '../lib/format';
import { EmptySketch, IconPlus } from '../components/Icons';

export interface InvoiceSummary {
  id: number;
  number: string;
  clientId: number;
  clientName: string;
  periodMonth: string;
  issuedOn: string;
  dueOn: string;
  status: 'sent' | 'late' | 'paid';
  currency: string;
  totalCents: number;
  paidAt: string | null;
  itemCount?: number;
}

export function StatusBadge({ status }: { status: 'sent' | 'late' | 'paid' }) {
  const label = status === 'paid' ? 'Paid' : status === 'late' ? 'Late' : 'Sent';
  return <span className={`badge badge-${status}`}>{label}</span>;
}

interface ClientOption {
  id: number;
  name: string;
  archived: boolean;
}

interface Preview {
  client: { id: number; name: string };
  month: string;
  entries: { id: number; date: string; projectName: string; userName: string; minutes: number; amountCents: number }[];
  totalMinutes: number;
  totalCents: number;
}

export function Invoices() {
  const { studio, today } = useAuth();
  const navigate = useNavigate();
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clientId, setClientId] = useState('');
  const [month, setMonth] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get<{ invoices: InvoiceSummary[] }>('/invoices');
      setInvoices(res.invoices);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    api
      .get<{ clients: ClientOption[] }>('/clients')
      .then((r) => {
        const active = r.clients.filter((c) => !c.archived);
        setClients(active);
        if (active.length > 0) setClientId(String(active[0].id));
      })
      .catch(() => undefined);
  }, [load]);

  useEffect(() => {
    if (!studio) return;
    setMonth((m) => m || today.slice(0, 7));
  }, [studio, today]);

  const loadPreview = useCallback(async () => {
    if (!clientId || !month) return;
    setPreviewing(true);
    setPreviewError(null);
    try {
      const params = new URLSearchParams({ clientId, month });
      const p = await api.get<Preview>(`/invoices/preview?${params.toString()}`);
      setPreview(p);
    } catch (err) {
      setPreview(null);
      setPreviewError(errorText(err));
    } finally {
      setPreviewing(false);
    }
  }, [clientId, month]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  async function createInvoice() {
    if (!preview || preview.entries.length === 0) return;
    setCreating(true);
    setError(null);
    try {
      const res = await api.post<{ invoice: { id: number; number: string } }>('/invoices', {
        clientId: Number(clientId),
        month,
      });
      navigate(`/invoices/${res.invoice.id}`);
    } catch (err) {
      setError(errorText(err));
      setCreating(false);
      void loadPreview();
    }
  }

  const currency = studio?.currency ?? 'GBP';

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="eyebrow">Invoices</div>
          <h1>Invoices</h1>
          <p className="sub">Made from unbilled time for one client and one month.</p>
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      <section className="card">
        <h2>Make a new invoice</h2>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="inv-client">Client</label>
            <select id="inv-client" value={clientId} onChange={(e) => setClientId(e.target.value)}>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="inv-month">Month</label>
            <input id="inv-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!preview || preview.entries.length === 0 || creating}
            onClick={createInvoice}
          >
            <IconPlus size={16} /> {creating ? 'Creating…' : 'Create invoice'}
          </button>
        </div>

        <div className="preview-box" aria-live="polite">
          {previewing ? (
            <p className="small muted">Checking unbilled time…</p>
          ) : previewError ? (
            <p className="small muted">{previewError}</p>
          ) : preview && preview.entries.length > 0 ? (
            <>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                <strong>
                  {preview.client.name} · {formatMonth(preview.month)}
                </strong>
                <span>
                  {preview.entries.length} {preview.entries.length === 1 ? 'entry' : 'entries'} ·{' '}
                  {formatMinutes(preview.totalMinutes)} ·{' '}
                  <strong>{formatMoney(preview.totalCents, currency)}</strong>
                </span>
              </div>
              <p className="small muted mt-8">
                Unbilled time from {preview.entries[0]?.date ? formatDate(preview.entries[0].date) : ''} to{' '}
                {formatDate(preview.entries[preview.entries.length - 1]!.date)}. Once the invoice is made, these entries
                are locked.
              </p>
            </>
          ) : preview ? (
            <p className="small muted">No unbilled time for {preview.client.name} in {formatMonth(preview.month)}.</p>
          ) : (
            <p className="small muted">Choose a client and a month to see the unbilled time.</p>
          )}
        </div>
      </section>

      <section className="card">
        <h2>All invoices</h2>
        {loading ? (
          <p className="muted">Loading invoices…</p>
        ) : invoices.length === 0 ? (
          <EmptySketch label="No invoices yet. Make the first one from this month’s unbilled time." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Client</th>
                  <th>Month</th>
                  <th>Issued</th>
                  <th>Due</th>
                  <th className="num">Total</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="strong" style={{ whiteSpace: 'nowrap' }}>
                      <Link to={`/invoices/${inv.id}`}>{inv.number}</Link>
                    </td>
                    <td>{inv.clientName}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatMonth(inv.periodMonth)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDate(inv.issuedOn)}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatDate(inv.dueOn)}</td>
                    <td className="num">{formatMoney(inv.totalCents, inv.currency)}</td>
                    <td>
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="right">
                      <Link to={`/invoices/${inv.id}`} className="small strong">
                        View →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
