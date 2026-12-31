import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { BudgetHealthStrip, type ProjectItem } from './Projects';

const project = (overrides: Partial<ProjectItem>): ProjectItem => ({
  id: 1,
  name: 'Brand refresh',
  code: 'BR-01',
  clientId: 1,
  clientName: 'Acme',
  budgetHours: 0,
  usedMinutes: 90,
  status: 'active',
  people: [],
  mine: true,
  ...overrides,
});

describe('BudgetHealthStrip', () => {
  it('renders without a closest project when none have a budget in hours', () => {
    const html = renderToString(<BudgetHealthStrip visible={[project({})]} />);
    expect(html).toContain('Projects shown');
    expect(html).toContain('Time used');
    expect(html).not.toContain('Closest to budget');
  });

  it('shows the closest project when projects have a budget', () => {
    const html = renderToString(
      <BudgetHealthStrip
        visible={[
          project({ id: 1, name: 'Brand refresh', budgetHours: 10, usedMinutes: 120 }),
          project({ id: 2, name: 'Website', budgetHours: 10, usedMinutes: 540 }),
        ]}
      />,
    );
    expect(html).toContain('Closest to budget');
    expect(html).toContain('Brand refresh');
  });
});
