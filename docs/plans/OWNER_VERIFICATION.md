# Owner verification without manual codes: plan (21 Dec 2026)

Owner: "Owner verification is an important step because me issuing a code manually is obviously the last resort but we need to be sure of claims."

## Today
"Claim this business" -> claim pending -> admin makes a one-time code in Admin, or "Verify with Facebook" (built, migration 096 + fb-verify; waits for Meta App Review, so only app admins/testers can use it). So in practice every claim needs the owner.

## Principle
Prove control of something the real business already has, using contact details WE already hold (from Muse / the bar's website / Google listing), never ones the claimant types in.

## Methods, strongest first
1. ~~Code to the listed business phone~~: DECIDED 21 Dec: not now. Owner wants free methods only (no SMS/voice, no Twilio).
2. **Email to an address on the bar's own website domain** (info@theirdomain): the server finds addresses on the website (or the domain from venues.website) and sends a code. Free with the existing email setup.
3. **Facebook page admin**: already built; needs Meta App Review + Business Verification.
4. **Code on their website / Instagram / Facebook bio**: app gives a code; website checked automatically by the server; social bios checked by admin with one tap in Admin (fast, not a code-issuing chore).
5. **Business documents** (company certificate or licence naming the business), uploaded privately, admin reviews.
6. **Admin manual code**: last resort, as now.

## Safeguards
- After a successful claim, the bar's page shows "Recently claimed. Not the real owner? Tell us" for 14 days (existing claim_disputes).
- Store the method on the claim (claims.method already exists); weak methods can be re-checked later.
- Changing the bar's phone or website re-triggers a check / alerts admin.
- Rate limits and admin alerts on repeated failed attempts (possible impersonation).
- **Acts**: methods 2, 4 and 6 (rarely have a business phone).
- **Team members (DECIDED: in the plan)**: the verified owner invites staff by username or a one-time invite link; staff use their own logins; every staff action is logged under their name (owner sees who did what); staff can run shows, deals, hours and replies but cannot claim, transfer, invite/remove others or delete the page; the **owner can remove a staff member at any time** (takes effect immediately, they get a notification); staff can leave by themselves; admin can see and remove staff too. Staff do not count as the owner for points/achievements tied to ownership, and cannot review the place (same rule as owners).

## DECIDED (21 Dec 2026)
- Free methods only: website-domain email, Facebook page admin, website code, social bio code, documents, admin code (last resort).
- **Instant**: website-domain email, Facebook page admin, code found on their own website.
- **One-tap admin approval** (Admin tab with a count): social bio code (admin opens the bio link from the card and taps Approve/Decline), business documents.
- Team members are part of the plan (above).

## Build order (when we do it)
1. DB: claim_checks table (method, code hash, target address/url, expiry, tries), staff table (venue/act, user, role, invited_by, added_at), RPCs with is_admin()/owner checks, rate limits; dispute window on claims.
2. Email (NEEDS the owner: a free email-sending account, e.g. Resend free tier 3,000 emails/month or Brevo 300/day, plus a DNS record on cyprusnights.com so codes come from noreply@cyprusnights.com and do not land in spam; the key goes in Supabase edge function secrets, never the repo): server reads the website for addresses on the same domain, sends a 6-digit code (expires 30 min, 5 tries).
3. Website code: server fetches the page and looks for the code.
4. Bio code + documents: Admin "Claims" one-tap cards (documents in a private storage bucket, deleted after decision).
5. Claim screen: shows the available methods for that place, strongest first; Recently claimed banner + "Not the real owner?"
6. Staff: invite, accept, list with Remove in owner tools; staff-aware owner checks (_biz_owner_ok etc.); activity log names.
7. Tests, privacy page (what we store for verification, documents deleted), FEATURES, HANDOFF.

## Email setup status (21 Dec 2026, waiting for the owner)
- Domain DNS is at Porkbun; Porkbun email forwarding is already on (MX fwd1/fwd2.porkbun.com, SPF include:_spf.porkbun.com).
- TODO owner: Porkbun → Domain Management → cyprusnights.com → Email → forward info@ and admin@ to their Gmail.
- noreply@ is only a sender name in Resend; no mailbox.
- Later: Resend account (EU region), DNS records in Porkbun (resend._domainkey TXT, send MX + TXT, _dmarc TXT), RESEND_API_KEY as a Supabase edge function secret (never in chat or the repo). Optionally use Resend as Supabase Auth SMTP.
