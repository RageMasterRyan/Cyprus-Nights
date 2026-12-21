# Owner verification without manual codes: plan (21 Dec 2026)

Owner: "Owner verification is an important step because me issuing a code manually is obviously the last resort but we need to be sure of claims."

## Today
"Claim this business" -> claim pending -> admin makes a one-time code in Admin, or "Verify with Facebook" (built, migration 096 + fb-verify; waits for Meta App Review, so only app admins/testers can use it). So in practice every claim needs the owner.

## Principle
Prove control of something the real business already has, using contact details WE already hold (from Muse / the bar's website / Google listing), never ones the claimant types in.

## Methods, strongest first
1. **Code to the listed business phone**: SMS, or an automated voice call for landlines, to venues.phone. Needs an SMS/voice provider (e.g. Twilio, ~EUR 0.05-0.10 per code to Cyprus) and an edge function; rate-limit per claim/user/number. OPEN: owner OK with the cost and setting up the provider account.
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
- **Team members**: verified owner invites staff to help run the page (own logins, own logged actions, owner can remove them). OPEN: first version or later?

## OPEN decision
Instant vs approval: suggested that strong methods (1, 2, 3, website code) verify instantly; weaker ones (social bio, documents) wait for admin's one-tap approval.
