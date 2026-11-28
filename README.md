# Campaign Studio

A standalone React + Vite workspace for Jamaica, Trinidad & Tobago, Barbados and Panama. It keeps the previous animated email/password sign-in, manual sign-out and 30-minute idle sign-out. Supabase is the backend and Vercel hosts the frontend.

## 1. Set up a new Supabase project

Use a **fresh** project. These SQL files do not migrate the database from your earlier studio. In **SQL Editor → New query**, run the files in this order before creating team accounts:

1. `supabase/001_schema.sql` — campaign data, profiles and core functions
2. `supabase/002_campaign_operations.sql` — approval, operations and template infrastructure
3. `supabase/003_private_sample_plan.sql` — original sample-plan function
4. `supabase/004_workspaces.sql` — required tenant, market, access, reporting, and creative policies. This file replaces the sample-plan function with the scoped version.

Keep the Email provider enabled and turn off public sign-ups. Create confirmed team accounts in **Authentication → Users**. Copy the UID of the person who should manage tenants. In SQL Editor, run this against the new project with their actual UID:

```sql
update public.profiles
set super_admin = true
where id = 'PASTE-THE-SUPABASE-AUTH-USER-UID-HERE';
```

The legacy `profiles.role` column alone does not grant workspace rights. Enable Realtime for private workspace presence and change notifications. The notifications contain no campaign row data. Team members without a market assignment see an empty workspace list.

## 2. Deploy separately on Vercel

1. Extract this ZIP and push the extracted contents to a **new private GitHub repository**. The original campaign sample data is in the SQL files, which are outside the deployed frontend.
2. In Vercel choose **Add New → Project** and import the new repo. Use **Vite**, repo root **`./`**, and **Node 24.x**. The included `vercel.json` builds with `npm run build` and serves `dist`.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the Vercel **Production** environment. Use the URL and browser-safe publishable key from the **new** Supabase project.
4. Deploy and open the new project URL. Sign in with the super admin account.

For local development, copy `.env.example` to `.env.local`, fill both variables and run `npm install` and `npm run dev`. To test the inactivity logic, run `npm test`.

## 3. Create a tenant, market, and access

1. Click **+ Add tenant** in the sidebar. Create the tenant, then create its first market from **Settings**.
2. Create a second market to try the sidebar switcher. A newly created tenant appears in the sidebar; each signed-in user sees the markets they have access to.
3. Select a market and open **Settings → Manage access**. Enter the email of an existing Supabase user and grant **Viewer**, **Editor**, or **Country admin**. Super admins can appoint country admins. Country admins can grant or revoke viewer/editor access in their own market.
4. Select an empty Jamaica workspace and open **Calendar → Seed from sample plan** to load the 40 original campaigns under November 2026. Other workspaces start empty.

## Workflows

- **Command Center** shows launches, approvals, blockers, missing results and upcoming QA. **Regional overview** compares markets you can access in the selected tenant.
- **Calendar** has month, week and agenda, day selection, drag/reschedule, completion and filters. **Campaigns** opens Sheet with bulk editing. Swimlane, campaign import/export, print/PDF and activity remain available.
- **Campaign drawer** offers overview, Android/iOS creative previews, launch details and performance. The previews are approximations. The original detailed editor handles Copy, Creative, scheduling and notes. Duplicate drafts into eligible markets within the same tenant.
- **Operations** retains approvals and comments, launch QA, audience and holdout, overlap warnings, templates and weekly reports. The Jamaica drawer surfaces push-volume, LOB, holiday and time-window warnings. These are review warnings, with a festival-exception checkbox. Scheduling is tracked in the workspace and sends are launched in CPaaS.
- **Assets** stores reusable creatives inside a market. Images are capped at 2 MB and can be copied onto a campaign.
- **Performance** accepts bulk CPaaS CSV. Map columns, confirm matches and import ready rows. Auto-matches use the selected market and CPaaS ID. If there is no unique match, choose the campaign manually. See `public/sample_results_bulk.csv` for a synthetic demo report.
- **Results** store one cumulative snapshot per campaign or individual daily snapshots. Re-uploading the same campaign and period replaces it. Modes are shown separately to avoid double-counting. Push CTR is clicks divided by delivered; in-app click rate is clicks divided by viewed. Missing counts stay blank. Hover or focus a funnel stage for the adjacent drop-off when both counts exist. Queued, failed and dismissed are separate counters. Totals are supplied by uploads; conversions and revenue appear only when provided. CSV alias matching was prepared without raw CPaaS exports, so review the mapping on your first upload.

## Acceptance checks on the deployed project

- Create two markets. Assign a separate account to just one as a viewer. In a private browser session verify it only sees that market, cannot edit or create a tenant, and cannot open or export another market. Then grant editor access and confirm edits work in that market only.
- Check that only the super admin can add tenants and markets. Verify country admins can update viewer/editor assignments without changing super admin rights.
- Upload the sample report twice against test campaigns, once per channel. Verify totals replace the original snapshot, dates are correct, the corresponding funnel reads correctly and no data appears in the other market.
- Try calendar drag, Sheet edits, an approval, a creative upload, team presence and sign-out. Test using disposable campaign data before inviting the full team.
