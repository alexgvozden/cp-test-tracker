import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, errorText } from '../lib/api';
import { formatDate, formatMinutes, formatMoney, formatMonth, formatTimestamp } from '../lib/format';
import { IconArrowLeft, IconCheck, IconPrint } from '../components/Icons';
import { StatusBadge, type InvoiceSummary } from './Invoices';

interface InvoiceDetailData extends InvoiceSummary {
  contactName: string;
  clientEmail: string;
  clientAddress: string;
  studioName: string;
}

interface InvoiceItem {
  id: number;
  entryId: number;
  projectName: string;
  userName: string;
  date: string;
  minutes: number;
  rateCents: number;
  amountCents: number;
  note: string;
}

export function InvoiceDetail() {
  const { id } = useParams();
  const [invoice, setInvoice] = useState<InvoiceDetailData | null>(null);
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get<{ invoice: InvoiceDetailData; items: InvoiceItem[] }>(`/invoices/${id}`);
      setInvoice(res.invoice);
      setItems(res.items);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function markPaid() {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/invoices/${id}`, { status: 'paid' });
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p className="muted">Loading invoice…</p>;
  if (!invoice) {
    return (
      <div className="stack">
        <div className="error-box" role="alert">
          {error ?? 'That invoice could not be found.'}
        </div>
        <Link to="/invoices" className="btn btn-small">
          <IconArrowLeft size={15} /> Back to invoices
        </Link>
      </div>
    );
  }

  const totalMinutes = items.reduce((s, i) => s + i.minutes, 0);
  const daysToPay = invoice.paidAt
    ? Math.max(
        0,
        Math.round(
          (new Date(invoice.paidAt).getTime() - new Date(`${invoice.issuedOn}T00:00:00Z`).getTime()) / 86400000,
        ),
      )
    : 0;

  return (
    <div className="stack">
      <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
        <Link to="/invoices" className="small muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <IconArrowLeft size={14} /> All invoices
        </Link>
        <div className="head-actions">
          <StatusBadge status={invoice.status} />
          <button type="button" className="btn" onClick={() => window.print()}>
            <IconPrint size={16} /> Print / Save as PDF
          </button>
          {invoice.status !== 'paid' && (
            <button type="button" className="btn btn-primary" onClick={markPaid} disabled={busy}>
              <IconCheck size={16} /> Mark as paid
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="error-box no-print" role="alert">
          {error}
        </div>
      )}

      <article className="invoice-sheet">
        <div className="invoice-top">
          <div className="invoice-brand">
            <img src="/brand/quillmark-seal.svg" alt="Studio seal" className="invoice-seal" width={56} height={56} />
            <div>
              <div className="invoice-title">{invoice.studioName}</div>
              <p className="muted small">Quillmark Studio · Time and design services</p>
            </div>
          </div>
          <div className="right">
            <div className="eyebrow small muted" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Invoice
            </div>
            <div className="strong" style={{ fontSize: '1.15rem' }}>
              {invoice.number}
            </div>
            <div className="mt-8">
              <StatusBadge status={invoice.status} />
            </div>
          </div>
        </div>

        <div className="invoice-meta">
          <div>
            <span className="label">Billed to</span>
            <div className="strong">{invoice.clientName}</div>
            {invoice.contactName && <div className="small muted">{invoice.contactName}</div>}
            {invoice.clientEmail && <div className="small muted">{invoice.clientEmail}</div>}
            {invoice.clientAddress && <div className="small muted">{invoice.clientAddress}</div>}
          </div>
          <div>
            <span className="label">For the month</span>
            <div>{formatMonth(invoice.periodMonth)}</div>
          </div>
          <div>
            <span className="label">Issued</span>
            <div>{formatDate(invoice.issuedOn)}</div>
          </div>
          <div>
            <span className="label">Due</span>
            <div>{formatDate(invoice.dueOn)}</div>
          </div>
        </div>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Project</th>
                <th>Person</th>
                <th>Work</th>
                <th className="num">Time</th>
                <th className="num">Rate</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{formatDate(it.date)}</td>
                  <td>{it.projectName}</td>
                  <td>{it.userName}</td>
                  <td className="small">{it.note || <span className="muted">—</span>}</td>
                  <td className="num">{formatMinutes(it.minutes)}</td>
                  <td className="num">{formatMoney(it.rateCents, invoice.currency)}/h</td>
                  <td className="num">{formatMoney(it.amountCents, invoice.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="invoice-total-row">
          <div className="invoice-total-box">
            <div>
              <div className="label">Total due</div>
              <div className="small muted">{formatMinutes(totalMinutes)} of work</div>
            </div>
            <div className="amount">{formatMoney(invoice.totalCents, invoice.currency)}</div>
          </div>
        </div>

        <p className="small muted mt-16">
          {invoice.status === 'paid' && invoice.paidAt
            ? `Paid on ${formatTimestamp(invoice.paidAt)} (${daysToPay} ${daysToPay === 1 ? 'day' : 'days'} after the issue date). Thank you.`
            : `Please pay by ${formatDate(invoice.dueOn)}. Each line is charged at the hourly rate in force on the day the work was done.`}
        </p>
      </article>
    </div>
  );
}
