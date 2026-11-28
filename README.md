# DeYalo Factory OS — V1 foundation

## Included in this package
- Responsive Arabic-first PWA interface.
- Supabase Auth sign-in integration.
- Role model: CEO, production manager, worker.
- Core screens: dashboard, inventory, production orders, finance, sales, team, reports, settings.
- SQL schema for inventory, stock movements, production orders and updates, finance, sales, daily cash closing, profiles and access policies.
- PWA manifest and service worker.

## Important status
This is a deployable development foundation, not a finished production ERP. The UI currently implements the core dashboard, inventory, production orders, finance and sales flows. The SQL schema includes additional V1 tables for stock movement, production updates and daily closing; their dedicated UI workflows still need implementation and testing before operational use. The employee attendance/payroll and full product costing modules are not included.

## Setup
1. Create a Supabase project.
2. Run `database.sql` in the Supabase SQL Editor.
3. In Supabase Project Settings > API, copy the Project URL and public anon/publishable key.
4. Paste them into `config.js`. Never use the `service_role` secret in browser code.
5. Create the owner's user in Supabase Authentication.
6. Promote the owner:
   `update public.profiles set role='ceo', full_name='Owner' where email='YOUR_EMAIL';`
7. Create staff users in Authentication, then promote the production manager:
   `update public.profiles set role='production_manager', full_name='Manager' where email='MANAGER_EMAIL';`
8. Deploy the folder to an HTTPS static host (e.g. Netlify Drop/manual deploy). Open the resulting URL in iPhone Safari and choose Share > Add to Home Screen.

## Initial assumptions
- Initial capital reference: EGP 70,000.
- Team: owner/CEO plus two workers; a production manager role is available.
- Initial models: Hoodie, Bomber, Zip-up, Varsity, Puffer.
- This system does not guarantee loss prevention. Reconcile cash and physically count stock regularly.
