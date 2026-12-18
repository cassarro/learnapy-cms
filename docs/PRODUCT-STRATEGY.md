# Learnapy Content Studio — Product Strategy

Status: Phase 1 (foundation). Source of truth for later phases. Change via PR with a log entry in `IMPLEMENTATION-LOG.md`.

## 1. Product summary

Learnapy Content Studio (`cms.learnapy.com`, repo `learnapy-cms`) is a **universal headless educational CMS**. Curriculum specialists, teachers, content creators, reviewers and publishers use it to **create, generate, validate, approve and publish** curriculum-aligned learning content.

It is a separate product from the **Learnapy Learning App** (`app.learnapy.com`, a PWA). The Learning App consumes *published* content through a secure, versioned **Content Delivery API** and owns everything about learners: students, classes, progress, subscriptions.

## 2. Product principles

1. **Headless and curriculum-agnostic.** Countries, curriculum frameworks, subjects, stages and levels are *data*, not code. Adding a new country or framework must not need a redeploy.
2. **No learner data.** The Studio never stores student progress, class rosters or children's personal records. Its users are adult professionals (staff, contractors, educators).
3. **Quality gates before publish.** Content flows through draft → review → approved → published. Separation of duties: authors cannot approve or publish their own work (enforced from Phase 4).
4. **Published content is immutable and versioned.** Consumers pin to an API major version and a content release; nothing changes under them silently.
5. **Honest UI.** Features that are not built are shown as *Planned*; no fake data or demo metrics are presented as real.
6. **Secure by default.** Authorisation is enforced on the server for every request. Client route-hiding is UX only.
7. **Low operational overhead.** Managed Google Cloud/Firebase services, one API service and one worker service, no Kubernetes or orchestrators, no paid third-party dependencies.

## 3. Users and roles

| Role | Primary job |
| --- | --- |
| Platform Administrator | Operates the Studio: organisations, workspaces, global access. |
| Curriculum Manager | Leads a workspace: curriculum frameworks, objectives, team membership. |
| Content Creator | Authors and AI-assists content items and activities. |
| Educator | Practising teacher contributing or adapting content. |
| Content Reviewer | Checks accuracy, alignment, accessibility, age-appropriateness; approves/rejects. |
| Publisher | Bundles approved content into releases and publishes to the delivery API. |

Roles map to fine-grained permissions (see `SECURITY-MODEL.md`) and are granted per **organisation** or per **workspace**.

## 4. Tenancy model

- **Organisation**: a customer/partner (e.g. a publisher, a ministry, Learnapy itself).
- **Workspace**: a unit of content work inside an organisation, typically one curriculum programme (e.g. "Malta Primary Mathematics"). Content, curriculum and teams live in workspaces.

## 5. Core capabilities (target)

| Module | Description | Phase |
| --- | --- | --- |
| Overview | Workspace dashboard, my roles, activity. | 1 |
| Settings | Workspace details, members & roles, audit log. | 1 |
| Curriculum | Countries, frameworks, subjects, stages, levels, strands. | 2 |
| Learning Objectives | Hierarchical objectives aligned to frameworks; cross-framework mapping. | 2 |
| Content Library | Lessons, explanations, questions, activities; versioning. | 3 |
| Activity Templates | Schema-driven activity types (MCQ, drag-drop, etc.) rendered by the app. | 3 |
| Media Library | Images/audio/video in Cloud Storage with alt-text and licensing metadata. | 3 |
| Review Queue | Review workflow, comments, checklists, approvals. | 4 |
| Publishing | Releases, publish/unpublish, Content Delivery API. | 5 |
| AI Generation | Prompted, objective-aligned generation via the worker and Cloud Tasks, always human-reviewed. | 6 |
| Analytics | Aggregate content-quality and usage analytics (no learner-level data). | 7 |

## 6. Relationship to the Learnapy Learning App

- Separate repositories, deployments and Firestore data. The Learning App never reads the CMS database.
- Shared **identity** is supported (same Firebase Auth users can sign in to both), but **content permissions live only in the CMS database**.
- The Learning App fetches published content through `GET /delivery/v1/...` (Phase 5) and may cache published JSON snapshots served from Cloud Storage/CDN for offline use. See `ARCHITECTURE.md` §7.

## 7. Success measures (post-launch)

- Time from objective to published, reviewed activity.
- Review rejection rate and rework count.
- Number of curriculum frameworks supported without code change.
- Delivery API availability and p95 latency.

## 8. Non-goals

- Learner management, grading, classes, payments (Learning App).
- A general-purpose website CMS.
- Real-time collaborative editing (may be reconsidered later).
