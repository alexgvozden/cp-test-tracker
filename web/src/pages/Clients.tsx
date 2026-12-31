import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../lib/api';
import { formatDate, formatMinutes, formatMoney, formatMonth } from '../lib/format';
import { EmptySketch, IconPlus } from '../components/Icons';

interface Client {
  id: number;
  name: string;
  contactName: string;
  email: string;
  phone: string;
  address: string;
  archived: boolean;
  projectCount: number;
  unbilledMinutes: number;
}

interface ClientFields {
  name: string;
  contactName: string;
  email: string;
  phone: string;
  address: string;
}

function ClientForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial?: Client;
  onSaved: () => Promise<void> | void;
  onCancel: () => void;
}) {
  const [fields, setFields] = useState<ClientFields>({
    name: initial?.name ?? '',
    contactName: initial?.contactName ?? '',
    email: initial?.email ?? '',
    phone: initial?.phone ?? '',
    address: initial?.address ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function set<K extends keyof ClientFields>(key: K, value: string) {
    setFields((f) => ({ ...f, [key]: value }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (initial) await api.patch(`/clients/${initial.id}`, fields);
      else await api.post('/clients', fields);
      await onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card">
      <h2>{initial ? `Edit ${initial.name}` : 'New client'}</h2>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`cl-name-${initial?.id ?? 'new'}`}>Client name</label>
          <input id={`cl-name-${initial?.id ?? 'new'}`} value={fields.name} onChange={(e) => set('name', e.target.value)} required maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor={`cl-contact-${initial?.id ?? 'new'}`}>Main contact</label>
          <input id={`cl-contact-${initial?.id ?? 'new'}`} value={fields.contactName} onChange={(e) => set('contactName', e.target.value)} maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor={`cl-email-${initial?.id ?? 'new'}`}>Email</label>
          <input id={`cl-email-${initial?.id ?? 'new'}`} type="email" value={fields.email} onChange={(e) => set('email', e.target.value)} maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor={`cl-phone-${initial?.id ?? 'new'}`}>Phone</label>
          <input id={`cl-phone-${initial?.id ?? 'new'}`} value={fields.phone} onChange={(e) => set('phone', e.target.value)} maxLength={40} />
        </div>
        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <label htmlFor={`cl-address-${initial?.id ?? 'new'}`}>Address</label>
          <textarea id={`cl-address-${initial?.id ?? 'new'}`} value={fields.address} onChange={(e) => set('address', e.target.value)} maxLength={300} rows={2} />
        </div>
      </div>
      {error && (
        <div className="error-box mt-16" role="alert">
          {error}
        </div>
      )}
      <div className="row mt-16">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {initial ? 'Save changes' : 'Add client'}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

interface ClientPayments {
  client: { id: number; name: string };
  payments: { id: number; number: string; periodMonth: string; paidOn: string; currency: string; totalCents: number }[];
  totalCents: number;
  lastPaidOn: string | null;
}

function ClientPaymentsPanel({ clientId }: { clientId: number }) {
  const [data, setData] = useState<ClientPayments | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api
      .get<ClientPayments>(`/clients/${clientId}/payments`)
      .then((res) => {
        if (alive) setData(res);
      })
      .catch((err) => {
        if (alive) setError(errorText(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [clientId]);

  return (
    <div className="payments-panel">
      {loading ? (
        <p className="small muted">Loading payments…</p>
      ) : error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : data ? (
        <>
          <p className="small muted mb-12">
            {data.payments.length} paid {data.payments.length === 1 ? 'invoice' : 'invoices'} ·{' '}
            {formatMoney(data.totalCents, data.payments[0]?.currency ?? 'GBP')} received in total
            {data.lastPaidOn ? <> · last payment {formatDate(data.lastPaidOn)}</> : null}
          </p>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>For the month</th>
                  <th>Paid on</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link to={`/invoices/${p.id}`}>{p.number}</Link>
                    </td>
                    <td>{formatMonth(p.periodMonth)}</td>
                    <td>{formatDate(p.paidOn)}</td>
                    <td className="num">{formatMoney(p.totalCents, p.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}

export function Clients() {
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [paymentsId, setPaymentsId] = useState<number | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get<{ clients: Client[] }>('/clients');
      setClients(res.clients);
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

  async function toggleArchived(c: Client) {
    setError(null);
    try {
      await api.patch(`/clients/${c.id}`, { archived: !c.archived });
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const visible = showArchived ? clients : clients.filter((c) => !c.archived);
  const archivedCount = clients.filter((c) => c.archived).length;

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="eyebrow">Clients</div>
          <h1>Clients</h1>
          <p className="sub">The studios, shops and people you do work for.</p>
        </div>
        <div className="head-actions">
          {archivedCount > 0 && (
            <label className="check">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Show archived ({archivedCount})
            </label>
          )}
          <button type="button" className="btn btn-primary" onClick={() => setAdding((v) => !v)}>
            <IconPlus size={16} /> New client
          </button>
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {adding && (
        <ClientForm
          onSaved={async () => {
            setAdding(false);
            await load();
          }}
          onCancel={() => setAdding(false)}
        />
      )}

      {loading ? (
        <p className="muted">Loading clients…</p>
      ) : visible.length === 0 ? (
        <div className="card">
          <EmptySketch label="No clients yet. Add your first client to start projects and invoices." />
        </div>
      ) : (
        <div className="client-list">
          {visible.map((c) =>
            editingId === c.id ? (
              <ClientForm
                key={c.id}
                initial={c}
                onSaved={async () => {
                  setEditingId(null);
                  await load();
                }}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <article key={c.id} className={`client-card${c.archived ? ' archived' : ''}`}>
                <div className="top">
                  <div>
                    <h3>{c.name}</h3>
                    <p className="small muted">
                      {[c.contactName, c.email, c.phone].filter(Boolean).join(' · ') || 'No contact details yet'}
                    </p>
                    {c.address && <p className="small muted">{c.address}</p>}
                  </div>
                  <div className="head-actions">
                    {c.archived && <span className="badge">Archived</span>}
                    <button
                      type="button"
                      className="btn btn-small"
                      onClick={() => setPaymentsId((cur) => (cur === c.id ? null : c.id))}
                    >
                      {paymentsId === c.id ? 'Hide payments' : 'Payments'}
                    </button>
                    <button type="button" className="btn btn-small" onClick={() => setEditingId(c.id)}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-small" onClick={() => toggleArchived(c)}>
                      {c.archived ? 'Restore' : 'Archive'}
                    </button>
                  </div>
                </div>
                <div className="row mt-16 small muted">
                  <span>
                    <strong>{c.projectCount}</strong> {c.projectCount === 1 ? 'project' : 'projects'}
                  </span>
                  <span>
                    Unbilled time: <strong>{c.unbilledMinutes > 0 ? formatMinutes(c.unbilledMinutes) : 'none'}</strong>
                    {c.unbilledMinutes > 0 ? ' (ready to invoice)' : ''}
                  </span>
                </div>
                {paymentsId === c.id && <ClientPaymentsPanel clientId={c.id} />}
              </article>
            ),
          )}
        </div>
      )}
    </div>
  );
}
