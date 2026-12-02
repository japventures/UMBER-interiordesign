# Project presentations

Staff open Presentations inside an authenticated project, select design or furniture records and rooms, and generate an HTML preview. Internal drafts and confirmed furniture prices are explicit opt-ins. This uses the existing project records and a deterministic UMBER template. No model service or new credentials are needed.

Generate does not write or publish. Save private draft creates a document with category presentation, status pending and visibility team through the existing authenticated saveEntry path. Each generation is a separate version. Publication is an explicit second action and requires all referenced source records to be shared with the client. Clients open a published presentation in Design & documents with their project access. The generator does not create public URLs or change Drive permissions.

The stored value is a validated snapshot of allowed presentation fields, compressed into a bounded gzip packet when supported. It contains no embedded images, raw source data, comments, members, invoices, banking fields, payment URLs or credentials. The existing 20,000-byte JSONB constraint, RLS, MFA and audit path remain unchanged. Oversized selections must be split by room.

The HTML uses an inert sandboxed viewer, escaped text and a restrictive CSP. Existing public UMBER branding is embedded for a portable HTML document. Only authenticated, verified raster attachments from the same project's visible records are embedded. PDF and PowerPoint files and external image links are not automatically converted. Missing visuals and the aggregate 20 MB media budget are reported in the preview. The staff-only Download HTML action creates a local copy containing the selected text and embedded images, with no public link.

Project, identity or client-preview changes invalidate pending generation, decompression, media resolution and save preparation. Existing session/project cleanup closes the viewer and releases private resources.

Tests cover the generator, stored snapshot validation and size boundaries, media handling, role views, draft/publication actions, HTML export, and stale responses. Browser interaction is an additional acceptance step when a supported browser is available.
