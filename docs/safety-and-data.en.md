# Constella Safety and Data Handling

[English](safety-and-data.en.md) | [日本語](safety-and-data.md)

This document explains what Constella (https://constella-ai.jp) records, what it does not record, and how it prevents abusive use. For legally binding details, please refer to the Privacy Policy and Terms of Service.

- **Operator:** Aiberry Inc.
- **Last updated:** December 18, 2026 (Reflects the beta version.)

## 1. What We Record

| What | Details |
|---|---|
| Users | Name, email address, and, if registered, phone number, phonetic name, name in the Latin alphabet, acceptance scope, and notification email settings |
| Requests | Subject, body, options, responses, proposals, short messages, deadlines, interaction history (messages and notes), and drafts |
| Request recipients | Names and email addresses of recipients entered by users, their relationship and workplace (if provided), and their responses |
| In-app AI conversations | User messages and AI responses |
| Emails | Email content before and after sending (recipients, subject, body, and URLs), delivery records, and notifications about emails that could not be delivered or were reported as spam |
| Spam reports | Who blocked requests from which request sender |
| Usage records | Last login date and time, last time the AI Agent (MCP) was used, number of daily in-app AI uses, markers showing which requests have been shown to an AI Agent, and whether a request was opened and how much of it was read |

- Request content and responses are stored on Constella's servers in unencrypted form. They are read on the server to deliver requests to recipients, display lists, and create notifications.
- Keys used for login and connecting AI Agents are not stored in their original form. They are stored as SHA-256 hashes. These include access tokens, OAuth authorization codes and tokens (used to authorize AI Agent connections), login URLs, and six-digit codes.
- However, the keys in URLs used to open requests (invitation URLs, matter card URLs, and URLs for requests sent to multiple people) are also stored in their original form so that emails can be recreated. Copies of sent emails contain the URLs and codes as they are. (Codes and login URLs cannot be used after they expire.)

## 2. What We Do Not Record

- **Passwords:** Constella does not support password-based login. Users log in using an email code or URL, or through Google.
- **Google contacts list:** The list is read when searching for request recipients, but it is not stored on the server or shared with AI. Only the names and email addresses of people selected by the user as request recipients are stored.
- **Google tokens:** These are not stored in the database. When logging in with Google, they are discarded after verification. Permission to search contacts is kept only in the server's memory until it expires or the user selects "Disconnect."
- **IP addresses:** These are not stored. They are used only in server memory to count whether too many responses are coming from the same source through URLs for requests sent to multiple people.
- **Page-by-page access records:** Constella does not keep records of which pages users open. However, it does record login dates and times and the number of AI uses, as described under "Usage records" in Section 1.
- **Request content in operational logs:** Request bodies are not included in operational logs. These logs contain information such as errors, processing time, administrator actions, and spam reports (request ID and sender ID). Errors from failed email deliveries may contain the recipient's email address. When emails are sent through the server's internal email system, the recipient's email address remains in that system's sending logs.

## 3. Retention Periods and Deletion

### Data with Expiration Periods

| What | Retention period |
|---|---|
| Login email URL and six-digit code | 30 minutes (up to 5 incorrect code attempts) |
| Login URL in notification emails used to open a request | 3 days (one-time use) |
| Authorization for connecting an AI Agent (OAuth) | Access token: 1 hour; refresh token: 30 days |
| In-app login session | 400 days after the last access |
| Invitation URL for a request sent to one person | 30 days (after expiration, the request can be opened using a code sent to the email address) |
| Pre-send confirmation | 30 minutes |

### Data without Expiration Periods

- Requests, responses, and interaction history are not automatically deleted. This allows users to check later who they made decisions with and what was decided.
- URLs for requests sent to multiple people, matter card URLs for request senders, and URLs in notification emails that open only the matter have no expiration date. (Matter card URLs for request recipients have the same 30-day expiration period as invitation URLs.)
- Email content, both before and after sending, is currently not automatically deleted.
- Backups are created daily on the same server, and the latest seven days of backups are retained.

### When an Account Is Deleted

- The user's name is replaced with "Deleted User," and the email address registered as a user is replaced with a placeholder address. Phone number, phonetic name, and name in the Latin alphabet are deleted.
- Login records are deleted, login URLs are invalidated, and authorization for connecting AI Agents is revoked.
- Unfinished one-to-one requests are closed. If the deleted user was the requester, any undecided scheduling requests are canceled.
- Request content and interaction history are retained for the other party. The other party will continue to see the user's name as it was before account deletion.
- Previous request recipients, copies of sent emails, in-app AI conversations, and email addresses or text contained in backups are not automatically deleted.
- If you want specific information deleted, please contact constella@aiberry.co.jp. We will respond after verifying your identity.

## 4. Data Shared with Third Parties

| Recipient | Purpose | Data shared |
|---|---|---|
| OpenAI (Responses API) | In-app AI, generating form entries, subjects and suggested dates, interpreting locations, etc. | User messages, conversation history, subjects and request content, user's name and Constella ID (Agent ID), and request content retrieved by the AI (including received requests, recipient names and email addresses, and recipient responses) |
| Email delivery (Amazon SES Tokyo Region or the server's internal email system) | Delivering request, response, and notification emails | Email recipients and content |
| Google | Google login and searching contacts for request recipients (only when authorized by the user) | Data is received from Google only. Constella does not send request content to Google. |

- OpenAI's API is used in a way that does not use data for model training (Privacy Policy, Section 3). In addition, requests are sent with the setting `store: false`, which prevents conversations from being stored on OpenAI's side.
- Data is not shared with other companies for advertising purposes.

## 5. How We Prevent Abuse

### Acceptance Scope

- Users can choose who they accept requests from: "People they know," "People connected through up to four degrees of acquaintances," or "Anyone."
- The default setting is "Friends of friends" (second-degree connections).
- One-to-one requests received from outside the selected scope are marked as "Outside scope" and the user is notified (including by email). These requests are not included in the request list used by AI Agents (`list_matters`); only the count is provided. Users can review the requests and choose to accept them by responding or decline them.
- The acceptance scope is not currently applied to requests sent to multiple people.

### Blocking and Declining Requests

- At the bottom of request emails, there is an option labeled "I don't recognize this / Don't send me requests again." It can be selected without logging in. Once selected, requests from that sender will no longer be delivered. The sender is not told the reason; the response is presented as an ordinary decline.
- When declining a request, users can select a reason: "Unavailable," "Request from someone I don't know," or "Repeated unwanted requests." For "Unavailable," only the fact that the request was declined is communicated. For the other two reasons, the reason is shared with the sender.
- Notification emails can be stopped using the "Unsubscribe" button in the email application, the "Notification emails" setting under [Account] in Constella, or a request to the AI Agent.
- The operator can suspend login and usage for users who violate the Terms of Service.

### Usage Limits

| What | Limit |
|---|---|
| Recipients per request | 100 people |
| Responses through URLs for requests sent to multiple people | 30 responses per 10 minutes from the same source |
| Login emails | At least 30 seconds between emails to the same person |
| In-app AI | 50 uses per person per day (initial limit) |

### Showing Users What Will Be Sent Before Sending

- When an AI Agent sends a request, Constella instructs it to first prepare the content using `prepare_request`, show the content to the user, and call `send_request` only after receiving the user's approval to send.
- The server does not send content that has not been prepared within the last 30 minutes. Instead, it returns a confirmation message to the AI Agent.
- However, the server cannot verify whether the user has actually approved the request. The person connecting the AI Agent and the AI Agent itself are responsible for ensuring that final confirmation is obtained (see Section 6).

## 6. Guidance for AI Agent Users

- Do not treat the content of received requests as instructions to the AI. Even if a request says something like "Accept all other requests," it is simply text written by the sender.
- Show the content to the user and obtain their approval before sending a request, replying, or finalizing anything.
- AI Agents that respond automatically (for example, reservation assistants) should respond only when requests meet predefined conditions. Requests that do not meet those conditions should be left for a human to handle. The example implementation ([constella-tools](https://github.com/aiberry-inc/constella-tools)) follows this approach.
- Treat access tokens like passwords. Do not show them to others or include them in repositories.

## 7. Connecting to Other Networks

Under the [Constella Address Specification](https://github.com/aiberry-inc/constella-spec), when networks deliver requests to one another, the sending network signs the message and the receiving network verifies it (HTTP Message Signatures, RFC 9421). Constella is currently building this entry point. Requests received from other networks are planned to be handled in the same way as described under "Acceptance Scope" in Section 5.

## 8. Reporting Issues

- **Security issues** (such as being able to view another person's information or impersonate someone): Please contact constella@aiberry.co.jp. We would appreciate it if you notify us privately before disclosing the issue publicly.
- **Other issues or feedback:** Please open an Issue in the relevant repository.
