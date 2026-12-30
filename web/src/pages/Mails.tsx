import { useEffect, useState } from 'react';
import { api, errorText } from '../lib/api';
import { formatDate, formatTimestamp } from '../lib/format';
import { EmptySketch } from '../components/Icons';

interface MailItem {
  id: number;
  kind: string;
  weekStart: string | null;
  toEmail: string;
  subject: string;
  body: string;
  createdAt: string;
}

export function Mails() {
  const [mails, setMails] = useState<MailItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ mails: MailItem[] }>('/mails')
      .then((r) => setMails(r.mails))
      .catch((err) => setError(errorText(err)))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <div className="eyebrow">Weekly mail</div>
          <h1>Weekly summary mails</h1>
          <p className="sub">
            Each week the studio’s summary mail is written here for the owner to read. Mail goes out to the address
            shown, one message per week.
          </p>
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <p className="muted">Loading mails…</p>
      ) : mails.length === 0 ? (
        <div className="card">
          <EmptySketch label="No weekly mails yet. The first one is written for last week on the next run, within five minutes." />
        </div>
      ) : (
        <div>
          {mails.map((m) => (
            <article key={m.id} className="mail-card">
              <div className="mail-head">
                <div>
                  <h3>{m.subject}</h3>
                  <div className="small muted">
                    To {m.toEmail}
                    {m.weekStart ? ` · week of ${formatDate(m.weekStart)}` : ''}
                  </div>
                </div>
                <span className="small muted">{formatTimestamp(m.createdAt)}</span>
              </div>
              <pre className="mail-body">{m.body}</pre>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
