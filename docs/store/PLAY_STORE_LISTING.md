# Google Play listing (draft, 22 Dec 2026)

Ready to paste into the Play Console when the developer account exists. Limits shown are Google's. Check the Data safety answers against public/privacy.html again just before submitting: if the app has changed, the privacy page wins.

## App name (max 30 characters)
Cyprus Nights

## Short description (max 80 characters)
Bars, live music, quizzes and sports showings across Cyprus, tonight and all week.

## Full description (max 4,000 characters)

Find a good night out in Cyprus.

Cyprus Nights puts every bar, taverna and live show on one map, so you can see what's open right now and what's on tonight, wherever you are on the island.

WHAT'S ON TONIGHT
• Live music, quizzes, karaoke, comedy, bingo and more, listed by night and district
• Sports: see which bars are showing the match, sorted by how many places have it on
• Opening hours on the map: lit up when a place is open, dark when it's closed

PLAN YOUR NIGHT
• Save shows and places, build a night plan and share it with friends
• Find my night suggests places that match what you like
• Taxi firms on the same map, with their phone numbers, for getting home safely
• Track my night (optional): share where you are with friends you choose, and it stops by itself when you say

YOUR NIGHT OUT PASSPORT
• Check in at places you visit and collect stamps and achievements
• Reviews come only from people who really visited, so you can trust them
• Earn points, climb the leaderboard and vote for your Bar of the Month

FREE FOR MEMBERS
Browsing is open to everyone. A free account (sign in with Google) unlocks deals, check-ins, reviews, plans and friends.

FOR BARS AND PERFORMERS
Claim your bar or act for free to keep your hours and shows up to date, post deals, reply to reviews and see how many people visit.

YOUR DATA
Your location is only used when you check in or choose to share it, and you can delete your account and everything in it from the app at any time.

## Category
Travel & Local (alternative: Lifestyle)

## Contact details (needed before publishing)
- Email: info@cyprusnights.com (set this up first, see LAUNCH_PAPHOS.md section 3)
- Website: https://cyprusnights.com
- Privacy policy: https://cyprusnights.com/privacy.html
- Account deletion page (Play asks for a web link): https://cyprusnights.com/privacy.html#delete-account

## Content rating questionnaire
- The app refers to alcohol (bars, drinks deals). Answer "yes" to references to alcohol. Expect a 16+/18+ style rating depending on country; that matches the minimum-age decision in LAUNCH_PAPHOS.md section 4.
- Users can interact (reviews, comments, friends): answer yes to user interaction and user-generated content; reviews can be reported and removed by admins.
- Shares location with other users: yes, only with friends the user picks (Track my night).

## Target audience
18 and over.

## Data safety form (answers drawn from public/privacy.html)

**Does the app collect or share user data?** Collects: yes. Shares with third parties: no (Supabase, Google sign-in and Firebase are service providers, which Play counts as not sharing). Data is not sold.

**Encrypted in transit:** yes. **Users can ask for deletion:** yes, in the app (Settings and privacy → Delete my account) and by email.

| Data type | Collected | Why | Optional? |
|---|---|---|---|
| Name (display name the user picks) | Yes | Account, shown on reviews and leaderboard | Required for an account |
| Email address | Yes | Sign-in and account contact | Required for an account |
| User IDs | Yes | Account | Required for an account |
| Precise location | Yes | Check-ins (used once, not stored) and Track my night (stored until the user deletes it) | Optional |
| Photos and videos | Yes | Review photos and videos the user uploads | Optional |
| Other user-generated content (reviews, comments) | Yes | App functionality | Optional |
| App interactions (check-ins, follows, plans) | Yes | App functionality, points and achievements | Optional |
| Crash logs / diagnostics | Yes | Error reports, deleted after 60 days | Automatic |
| Device or other IDs (push token) | Yes | Notifications | Optional |
| Date of birth | Yes | Birthday achievement only | Optional |

Not collected: financial info, contacts, messages, health, web browsing history, advertising ID.

## Screenshots to take (phone, portrait)
1. Map on Open now in Paphos at night, with lit bars
2. Events list for tonight
3. Sports: a match with the bars showing it
4. A bar page with hours, shows and reviews
5. Night Out Passport with stamps
6. A night plan shared with friends

Claude can take these with the test browser at phone size when the store account is ready.
