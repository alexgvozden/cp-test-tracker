-- Days after the issue date that new invoices fall due.
alter table studios
  add column payment_terms_days int not null default 14
  check (payment_terms_days between 0 and 120);
