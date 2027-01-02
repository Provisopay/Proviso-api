# Changelog

Notable changes to this repository. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Phase 5: wallet sign-in and sessions, access rules, organization registration, private drafts and documents, the event indexer with rebuild, orders, timeline and tasks, hourly balance comparison, monitoring, notifications, CSV export, auditor access, the generated API description, the first migrations and a backup-and-restore script
- In-memory data layer, fake ports and seed data so every feature is tested without a network or a database
- Project scaffold: folders, data models, placeholders and CI checks. No feature works yet
- Code of conduct, security policy and this changelog
- Apache-2.0 license
- Private tables for organization and budget names

### Changed

- Chain-derived tables can now be emptied without losing private data
