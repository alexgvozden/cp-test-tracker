# Changelog

All notable changes to Quillmark are recorded here. The format follows Keep a Changelog.

## [Unreleased]

### Fixed
- The studio seal on invoice pages now loads from the correct folder.
- The Team page workload report now loads in a single database query, so it opens promptly for studios with many time entries.
- The client payments panel now shows an empty list for a client with no paid invoices.
- The Projects page now shows its summary and project list when none of the projects have a budget in hours.

### Added
- Projects page filters by client and budget state, with a budget health summary of the projects shown.
- Studio seal on the sign-in page and invoice sheets, and payment timing on paid invoices.
- Payment terms in days on Settings, used as the due date for new invoices.
- Payments panel per client on the Clients page, listing paid invoices and the last payment.
- Workload by project on the Team page.
- Today page with a running timer, today's entries and quick add.
- Week grid of projects by days, edited in place.
- Projects with budget hours, used time and people, plus a project page with paged entries and an SVG weekly chart.
- Clients, invoices made from unbilled time of a client and month, printable invoice pages, and sent, late and paid states.
- Team management with owner and member roles, studio settings for hourly rates, currency and week start.
- Background worker that stops timers over 12 hours, marks overdue invoices late and writes weekly summary mails.

## [1.0.0] - 2026-12-31

### Added
- First release of Quillmark with the sample studio seed.
