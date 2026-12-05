# Verification sample: hand check

30 claims, seed `20261205` (`pnpm tsx scripts/sample.ts --seed 20261205` regenerates the same sample from the same guides).
4 per library guide (24) and 2 from each of 3 agent guides (6). Only tested or sourced claims.

- Fields: review_details 3, wait 3, gotcha 4, setup_step 3, scope 2, blocker 3, requirement 3, review_gate 3, managed_oauth 3, probe 3
- Evidence: sourced 26, tested 4
- Agent guides (from the local store; live runs before this commit): Calendly (`calendly`, version 1, run 004f19da-5b4c-42c3-82d7-ce509396cfab, 2026-12-04); Pipedrive (`pipedrive`, version 1, run b5098623-98fd-4d36-91ee-9d42737e85a5, 2026-12-04); Zoho CRM (`zoho-crm`, version 1, run 6e6f3972-0685-42b5-8ac3-cda7b9db849b, 2026-12-04).

**How to check.** Open the link and find the quote (Ctrl+F a few words). Then put one verdict in `docs/verification-sample.csv`, column `my_verdict`:

- `correct`: the page says it and the claim follows from it.
- `corrected`: wrong or overstated. Write what's right in `my_note`.
- `unverifiable`: the page is gone, or you can't confirm or refute it (for tested claims: you can't re-run the check).

Tested claims have no quote: the agent observed them itself (OAuth discovery document, authorize endpoint with a dummy client, console GET). To check one, open the URL; the observation is shown.

## GitHub (library)

### V01 · review_details · sourced

- [ ] **Claim:** Paid tier required: no
- **Source:** <https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app>
- **Quote:** “You can create and register an OAuth app under your personal account or under any organization you have administrative access to.”
- Verdict: correct / corrected / unverifiable

### V02 · wait · sourced

- [ ] **Claim:** Wait: no wait
- **Source:** <https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app>
- **Quote:** “For OAuth toolkits, the dashboard shows the redirect URI to add in the provider's developer portal.”
- Verdict: correct / corrected / unverifiable

### V03 · gotcha · sourced

- [ ] **Claim:** OAuth app tokens don't expire by default; you can opt into 8-hour tokens with refresh tokens.
- **Source:** <https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/differences-between-github-apps-and-oauth-apps>
- **Quote:** “OAuth app tokens re long-lived by default.”
- **Guide note:** Typo 're' is on GitHub's page; quoted verbatim.
- Verdict: correct / corrected / unverifiable

### V04 · setup_step · sourced

- [ ] **Claim:** Set the Authorization callback URL to Composio's callback (https://backend.composio.dev/api/v3/toolkits/auth/callback).
- **Source:** <https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app>
- **Quote:** “In "Authorization callback URL", type the callback URL of your app.”
- Verdict: correct / corrected / unverifiable

## Gmail (Google) (library)

### V05 · scope · sourced

- [ ] **Claim:** gmail.send (sensitive) triggers review: yes
- **Source:** <https://support.google.com/cloud/answer/13463817>
- **Quote:** “use the sensitive https://www.googleapis.com/auth/gmail.send scope instead.”
- Verdict: correct / corrected / unverifiable

### V06 · blocker · sourced

- [ ] **Claim:** Connections silently die after a week.: App is still in Testing mode.
- **Source:** <https://support.google.com/cloud/answer/15549945>
- **Quote:** “Authorizations by a test user will expire seven days from the time of consent.”
- Verdict: correct / corrected / unverifiable

### V07 · requirement · sourced

- [ ] **Claim:** For restricted scopes: an annual security assessment.
- **Source:** <https://support.google.com/cloud/answer/13465431>
- **Quote:** “applications requesting access to restricted scopes must undergo an annual security assessment.”
- Verdict: correct / corrected / unverifiable

### V08 · review_gate · sourced

- [ ] **Claim:** Review required for production: no
- **Source:** <https://support.google.com/cloud/answer/13463073>
- **Quote:** “If your app utilizes only non-sensitive scopes, it is not mandatory for your app to complete the app verification process.”
- **Guide note:** Baseline with non-sensitive scopes only; sensitive/restricted scopes add verification via the scope picker.
- Verdict: correct / corrected / unverifiable

## LinkedIn (library)

### V09 · managed_oauth · sourced

- [ ] **Claim:** Composio-managed OAuth available: yes
- **Source:** <https://docs.composio.dev/toolkits/linkedin>
- **Quote:** “Composio-managed OAuth available”
- **Guide note:** Badge on the toolkit page; the toolkit is also listed under 'Composio-managed OAuth available' in the managed-auth directory (https://docs.composio.dev/toolkits/managed-auth), whose list is rendered client-side.
- Verdict: correct / corrected / unverifiable

### V10 · wait · sourced

- [ ] **Claim:** Wait: no wait
- **Source:** <https://learn.microsoft.com/en-us/linkedin/shared/authentication/getting-access>
- **Quote:** “LinkedIn products can be enabled after creating a new application.”
- Verdict: correct / corrected / unverifiable

### V11 · gotcha · sourced

- [ ] **Claim:** Changing scopes forces every user to re-authenticate.
- **Source:** <https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow>
- **Quote:** “If the scope permissions are changed in your app, your users must re-authenticate to ensure that they have explicitly granted your application all of the permissions that it is requesting on their behalf.”
- Verdict: correct / corrected / unverifiable

### V12 · setup_step · sourced

- [ ] **Claim:** Auth tab: add the redirect URL https://backend.composio.dev/api/v3/toolkits/auth/callback.
- **Source:** <https://learn.microsoft.com/en-us/linkedin/shared/authentication/authorization-code-flow>
- **Quote:** “Ensure that the redirect URI passed in the request match the redirect URI added in the developer application under the Authorization tab.”
- Verdict: correct / corrected / unverifiable

## Microsoft Outlook (Graph) (library)

### V13 · review_details · sourced

- [ ] **Claim:** Paid tier required: no
- **Source:** <https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview>
- **Quote:** “No license is required to become a verified publisher.”
- Verdict: correct / corrected / unverifiable

### V14 · scope · sourced

- [ ] **Claim:** Mail.Read (delegated) (basic) triggers review: no
- **Source:** <https://learn.microsoft.com/en-us/graph/permissions-reference>
- **Quote:** “The Mail.Read delegated permission is available for consent in personal Microsoft accounts.”
- **Guide note:** Graph lists AdminConsentRequired: No for the delegated permission.
- Verdict: correct / corrected / unverifiable

### V15 · blocker · sourced

- [ ] **Claim:** Work users see 'Need admin approval' when connecting.: The tenant blocks user consent for unverified publishers, or you request an admin-consent permission.
- **Source:** <https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview>
- **Quote:** “Organization admins can configure user consent policies that include publisher verification status as primary policy criteria.”
- Verdict: correct / corrected / unverifiable

### V16 · requirement · sourced

- [ ] **Claim:** The publisher domain can't be *.onmicrosoft.com.
- **Source:** <https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview>
- **Quote:** “the app's publisher domain can't be *.onmicrosoft.com to be publisher verified”
- Verdict: correct / corrected / unverifiable

## Notion (library)

### V17 · review_gate · sourced

- [ ] **Claim:** Review required for production: no
- **Source:** <https://developers.notion.com/docs/authorization>
- **Quote:** “You can start authorization as soon as you configure the integration’s client credentials and redirect URI; Marketplace submission or review is not required.”
- Verdict: correct / corrected / unverifiable

### V18 · managed_oauth · sourced

- [ ] **Claim:** Composio-managed OAuth available: yes
- **Source:** <https://docs.composio.dev/toolkits/notion>
- **Quote:** “Composio-managed OAuth available”
- **Guide note:** Badge on the toolkit page; the toolkit is also listed under 'Composio-managed OAuth available' in the managed-auth directory (https://docs.composio.dev/toolkits/managed-auth), whose list is rendered client-side.
- Verdict: correct / corrected / unverifiable

### V19 · review_details · sourced

- [ ] **Claim:** Security assessment: no
- **Source:** <https://developers.notion.com/guides/connections-and-tokens/public-integrations/overview>
- **Quote:** “You can create and use a public connection without listing it.”
- **Guide note:** Notion's security review applies only to Marketplace listing.
- Verdict: correct / corrected / unverifiable

### V20 · wait · sourced

- [ ] **Claim:** Wait: no wait
- **Source:** <https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app>
- **Quote:** “For OAuth toolkits, the dashboard shows the redirect URI to add in the provider's developer portal.”
- Verdict: correct / corrected / unverifiable

## Slack (library)

### V21 · gotcha · sourced

- [ ] **Claim:** Scope or redirect changes on a listed app don't work until re-reviewed; keep a staging app.
- **Source:** <https://docs.slack.dev/slack-marketplace/slack-marketplace-review-guide>
- **Quote:** “any updates you make in your app that may be affected by your Slack app configuration (such as scope changes or updated redirect URIs) will not work until you have submitted and published the changes.”
- Verdict: correct / corrected / unverifiable

### V22 · setup_step · sourced

- [ ] **Claim:** Your place in the queue resets each time you resubmit.
- **Source:** <https://docs.slack.dev/slack-marketplace/slack-marketplace-review-guide>
- **Quote:** “During this part of the review, your place in the queue is reset each time you resubmit.”
- Verdict: correct / corrected / unverifiable

### V23 · blocker · sourced

- [ ] **Claim:** Your agent can only read one page of channel history per minute.: Your app is commercially distributed but not approved for the Slack Marketplace.
- **Source:** <https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps>
- **Quote:** “will be limited to 1 request per minute, unless they are approved for the Slack Marketplace.”
- Verdict: correct / corrected / unverifiable

### V24 · requirement · sourced

- [ ] **Claim:** Marketplace listing for commercial distribution.
- **Source:** <https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps>
- **Quote:** “The updated terms confirm that the Slack Marketplace is the only appropriate channel for commercially distributing apps built with Slack APIs”
- Verdict: correct / corrected / unverifiable

## Calendly (agent)

### V25 · probe · tested

- [ ] **Claim:** Developer console loads: https://app.calendly.com/integrations: failed: DNS lookup failed for app.calendly.com: getaddrinfo ENOTFOUND app.calendly.com
- **Source:** <https://app.calendly.com/integrations>
- Verdict: correct / corrected / unverifiable

### V26 · probe · tested

- [ ] **Claim:** OAuth/OIDC discovery document for auth.calendly.com: not found: https://auth.calendly.com/.well-known/openid-configuration -> 404; https://auth.calendly.com/.well-known/oauth-authorization-server -> 404
- **Source:** <https://auth.calendly.com/.well-known/openid-configuration>
- Verdict: correct / corrected / unverifiable

## Pipedrive (agent)

### V27 · probe · tested

- [ ] **Claim:** Authorize endpoint with a dummy client_id (oauth-runway-probe): HTTP 200; final URL https://oauth.pipedrive.com/auth/login?return_url=https%3A%2F%2Foauth.pipedrive.com%2Foauth%2Fauthorize%3Fclient_id%3Doauth-runway-probe%26response_type%3Dcode%26redirect_uri%3Dhttps%253A%252F%252Fexample.com%252Fcb; page says: "Log in Not a Pipedrive user? Try it free Log in Please log in to continue Email Password Log in Remember me Forgot password? or access quickly Google SSO Don't have an account? English (US) 한국어 繁體中文 日本語 Украї́нська мо́ва Русский Čeština Türkçe Thai Svenska Suomi Română Português (Brasil) Polski Nors"
- **Source:** <https://oauth.pipedrive.com/oauth/authorize?client_id=oauth-runway-probe&response_type=code&redirect_uri=https%3A%2F%2Fexample.com%2Fcb>
- Verdict: correct / corrected / unverifiable

### V28 · gotcha · tested

- [ ] **Claim:** PKCE with S256 is supported (advertised in the discovery document).
- **Source:** <https://oauth.pipedrive.com/.well-known/oauth-authorization-server>
- Verdict: correct / corrected / unverifiable

## Zoho CRM (agent)

### V29 · review_gate · sourced

- [ ] **Claim:** Review kind: app review
- **Source:** <https://www.zoho.com/developer/help/creator/publishing-applications-to-marketplace.html>
- **Quote:** “The application will be published in the Zoho Market place once the Zoho Marketplace team reviews your application. Note: Once you publish your application for the first time, you need to register your application for review in Zoho Marketplace.”
- Verdict: correct / corrected / unverifiable

### V30 · managed_oauth · sourced

- [ ] **Claim:** Composio-managed OAuth available: yes
- **Source:** <https://docs.composio.dev/toolkits/zoho>
- **Quote:** “Composio-managed OAuth available”
- Verdict: correct / corrected / unverifiable

