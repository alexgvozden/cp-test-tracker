import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { SignIn } from '../pages/SignIn';
import { StatusBadge } from '../pages/Invoices';
import { WeeklyChart } from '../components/Chart';
import invoiceDetailSource from '../pages/InvoiceDetail.tsx?raw';

describe('pages render', () => {
  it('renders the sign-in page with the studio brand', () => {
    const html = renderToString(
      <MemoryRouter>
        <AuthProvider>
          <SignIn />
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(html).toContain('Quillmark');
    expect(html).toContain('Welcome back');
    expect(html).toContain('Sign in');
  });

  it('renders invoice status badges', () => {
    expect(renderToString(<StatusBadge status="paid" />)).toContain('Paid');
    expect(renderToString(<StatusBadge status="late" />)).toContain('Late');
    expect(renderToString(<StatusBadge status="sent" />)).toContain('Sent');
  });

  it('loads the studio seal on the invoice page from the brand folder', () => {
    expect(invoiceDetailSource).toContain('src="/brand/quillmark-seal.svg"');
  });

  it('draws the weekly bar chart as SVG with one bar per week', () => {
    const data = [
      { weekStart: '2026-11-02', minutes: 120 },
      { weekStart: '2026-11-09', minutes: 300 },
      { weekStart: '2026-11-16', minutes: 0 },
    ];
    const html = renderToString(<WeeklyChart data={data} title="Hours on the project" />);
    expect(html).toContain('<svg');
    expect(html).toContain('Hours on the project');
    expect(html).toContain('7h'); // 120 + 300 minutes = 7 hours total over 3 weeks
    expect((html.match(/<rect/g) ?? []).length).toBe(3);
  });
});
