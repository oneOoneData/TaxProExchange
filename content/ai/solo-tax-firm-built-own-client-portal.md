---
title: "How a One-Person Tax Firm Built Its Own Client Portal"
description: "In November 2026 a solo California tax firm replaced TaxDome with its own client portal, built in three days with an AI coding assistant. What it does, how it's secured, what it costs, and whether you should do it too."
author: "Koen Van Duyse"
authorLinkedIn: "https://www.linkedin.com/in/koenvanduyse/"
authorReddit: "https://www.reddit.com/user/RepliKoen/"
authorTPE: "https://www.taxproexchange.com/p/koen-van-duyse-8123510e"
authorBio: "Koen has been working in AI for the last two years, with an emphasis on conversational AI. In his spare time he is partner of a small tax firm in Southern California and runs the Tax Pro Exchange."
authorImage: "/images/authors/koen-van-duyse.jpg"
date: "2026-11-28"
modified: "2026-11-28"
slug: /insights/solo-tax-firm-built-own-client-portal
tags:
  - AI
  - Client Portal
  - TaxDome
  - Security
  - Claude Code
  - Firm Tools
previewImage: /images/solo-firm-client-portal.jpg
imageAlt: "Architecture of a solo firm's client portal: every request goes through the app; client data lives in one database"
---

# How a One-Person Tax Firm Built Its Own Client Portal

In November 2026 I replaced TaxDome with a client portal of my own at portal.cardifftax.com. I'm a one-person tax firm in California with under 200 clients. I built it with an AI coding assistant in three days, and it now does everything I used TaxDome for.

## Why I built my own

I started building for two reasons.

- **Price and lock-in:** TaxDome keeps raising its price. I don't want to be locked in with them, or with any other vendor.
- **Control:** I want to add my own AI features, including my own MCP server (a way to connect an AI assistant like Claude to my data), without depending on someone else's software.

My TaxDome subscription runs until April 2027, so I had a full season of overlap as a safety net. That made the experiment low-risk.

## What the portal does

Clients get one simple place to do their part of the return; I get one place to see where everyone stands.

| Feature | What the client does | What I see and do |
| --- | --- | --- |
| Sign-in | Enters their email and a 6-digit code; no password to remember | Invite-only accounts; my own login also needs an authenticator app |
| Documents | Uploads W-2s, 1099s and statements from a phone or computer | Files sorted by year and folder; new uploads flagged; private firm-only files |
| Tax organizer | Answers a smart questionnaire that saves as they go | Pre-filled from last year; one-year questions start blank; I can seal a reviewed organizer |
| E-signatures | Signs engagement letters and Form 8879 in the portal | Identity verification (KBA) for 8879s; a handwritten fallback when it fails |
| Invoices | Pays by card or bank transfer | Invoices, receipts and balances per client |
| Messages | Chats with me by topic ("2026 return") | All conversations in one inbox, plus my emails with that client synced from Gmail |

Every email the portal sends says only that something is waiting and links to the portal: no file names, amounts or tax details ever go out by email. I also get a blind copy of each one, so I know exactly what my clients received.

## How it's built, in plain words

The portal is one web app plus a handful of rented services, each doing one job. Nothing runs on a computer in my office.

![Portal architecture: clients and firm connect over HTTPS to the portal app (Next.js on Vercel), which checks every request and talks to Supabase, Fly.io, BoldSign, Stripe, Resend, Gmail and Backblaze B2](/images/solo-firm-client-portal-architecture.svg)

The browser never talks to the database directly: every click goes through the app, which checks who you are and what you may see before it does anything. Client records and files live only in Supabase. The other services each get just what their job needs, and the weekly backup is encrypted before it leaves.

I used common, well-documented tools: Next.js for the app, Supabase (a managed Postgres database with file storage and sign-in), Vercel to host it, ClamAV for virus scanning on a small Fly.io server, BoldSign for e-signatures, Stripe for payments and Resend for email. All of the code is in a private GitHub repository.

## Security came first

A tax portal is a box full of SSNs, so I designed for the two worst cases first: someone taking over my login, and one client seeing another client's files. The FTC Safeguards Rule and IRS Publication 4557 require a Written Information Security Plan (WISP), and I wrote a portal addendum to mine alongside the code.

- **Logins:** no passwords at all; clients get a one-time email code. My firm login also needs an authenticator app, every time. Sessions end after 30 minutes of inactivity.
- **Separation:** the database refuses every direct connection from a browser. The app checks on every request that the person is allowed to see that client, and automated tests try to break that rule on every significant change.
- **Encryption:** everything is encrypted in transit and at rest. SSNs and bank numbers typed into organizers are encrypted a second time, field by field, and I see them masked (•••• 6789) unless I deliberately reveal one, which is logged.
- **Virus scanning:** every upload is scanned before anyone can open it.
- **Audit trail:** an append-only log records every sign-in, upload, download, signature and change. Nobody, including me, can edit or delete it.
- **E-signatures:** for Form 8879 the client passes identity verification (KBA) first, as the IRS requires for remote signing. The signed PDF and its audit trail are kept with the return. (KBA works in testing; at the time of writing, BoldSign is switching it on for my live account.)
- **Backups:** a full backup every week, encrypted with a key that only I hold, stored with a separate provider. I test a restore every quarter.

I also kept the data small. There is no SSN or bank field anywhere except inside the organizer, and emails never carry details.

## Building it with an AI coding assistant

I built the portal with Claude Code, an AI assistant that writes and runs code in a terminal. I decided what to build and how it should behave; it wrote the code, ran the tests and deployed; I checked the result before relying on it.

**How I worked**

1. **A plan in phases.** Sign-in and documents first, then billing, e-signatures, organizers, messages and finally the migration. Each phase went live before the next started.
2. **Security rules up front.** Before any code, we wrote down the non-negotiables: no client sees another's data, SSNs never leave the server unmasked, nothing sensitive in emails, everything logged.
3. **Real screenshots as feedback.** Most of my input was "this looks cramped on my phone" or "TaxDome shows it like this" with a screenshot. That worked far better than writing specs.
4. **Tests against the real system.** For the risky parts (client separation, sealed organizers, encrypted fields, the Claude connector) the assistant wrote tests that try to break the rules, and they run again after changes.

**What worked well**

- Speed: a feature like Stripe invoicing or e-signatures went from idea to live in a day or two.
- Breadth: it handled things I'd never have learned in time, like OAuth, webhook signatures and encrypted backups.
- Pushback: it flagged trade-offs (cost, security, IRS rules) and warned me when an idea was risky.

The assistant is fast, but you still own the result. Test the important flows yourself, read what it tells you, and don't skip the boring checks.

## The team

I'm a one-person firm, but the portal has a small team of AI agents, each with one job:

| Role | What it does |
| --- | --- |
| Builder | Writes the code for new features and fixes |
| Security auditor | Reviews changes for security problems before they go live |
| Maintenance | Keeps the portal running: updates, fixes and checks |
| Orchestrator | A recurring Claude job that checks on a schedule for any work that needs doing and hands it to the right agent |

All four agents can talk to each other through a shared message board.

For example, the security auditor ran its own separate audit before launch and found 20 items that had to be fixed before the portal could go live.

I decide what gets built and sign off on anything that touches client data.

## Moving out of TaxDome

TaxDome lets you export everything: a folder per client with their details, documents, invoices and organizers. Mine held 79 accounts and 1,050 files (1.1 GB).

1. **Review first.** The assistant analyzed the export and produced a spreadsheet with one row per account: documents, invoices, login emails and anything unusual. I marked each YES or NO; 67 came over and 12 stayed behind.
2. **Import, re-runnable.** A script created each account and contact (without inviting anyone), kept every document in its original folder and year, and stored the billing history as read-only. Every record remembers its TaxDome ID, so running it again never creates duplicates, which mattered when my laptop ran out of memory halfway through.
3. **Last year's organizers.** TaxDome's raw export stores organizer answers by internal question numbers, which can't be mapped safely. Instead I export each client's filled-in organizer as a CSV, and a script matches it question by question. Next year's organizer then starts pre-filled, with this year's questions left blank and a note asking the client to check everything.
4. **Open invoices stayed in TaxDome.** I'm collecting the few unpaid ones there rather than moving money records mid-stream.

In the end 1,034 files and 67 accounts came over, and I'm inviting clients a few at a time, starting with two friendly ones.

## What it costs

Running the portal costs about $120 a month in services, plus small per-use fees. Approximate, as of November 2026:

| Service | What for | Per month (USD) |
| --- | --- | --- |
| Supabase Pro | Database, file storage, sign-in, daily backups | 25 |
| Vercel Pro | Hosting the app | 20 |
| BoldSign Enterprise API | E-signatures (40 documents included) | 30, plus 1.50 per KBA attempt |
| Fly.io | Virus-scanning server that sleeps when idle | about 2 to 5 |
| Resend | Notification emails | 0 to 20, depending on volume |
| Backblaze B2 | Encrypted off-site backups | under 1 |
| GitHub | Private code repository and the backup job | 0 |
| Stripe | Card and bank payments | per payment only (Stripe's standard fees) |
| Claude Team plan (or higher) | Needed to connect Claude to the portal's MCP server | 40 or more |

The real cost was my time: three days of working sessions to build it, and an hour here and there to keep it updated. It isn't much cheaper than a subscription today. What I get is a portal that does what my firm needs, with data I control and a price no vendor can raise.

**What I learned: security is costly, both monetary and in time**

Almost all of the cost comes from security, and security isn't optional:

- **Identity verification (KBA):** to let clients sign Form 8879 remotely, I needed BoldSign's Enterprise API plan at $30 a month, plus $1.50 for every KBA attempt.
- **A vendor contract for AI:** before Claude can touch client data, it has to be on a business plan (Team or higher) that comes with a vendor contract. That's $40 a month or more.
- **Backups and scanning:** encrypted off-site backups and virus scanning of every upload each add their own fees.

Building my own still made sense for me, because I already pay for most of these services for other software I run. The portal mostly adds to accounts I already have.

Time is the other factor: I estimate one third of my time building actually went to security. Security and automation don't match well, so a lot of security steps or safeguards mean doing things manually (even though the AI could do it).

If you're starting from zero, you would pay for all of them just for the portal, and an off-the-shelf portal may well be cheaper. The trade-off is the reason I built mine: with a vendor, you risk getting locked in, and you don't have full control.

## Should you do this?

If you're comfortable with technology and care about owning your client data, it's now realistic for a solo firm to build its own portal. It does take ongoing work.

**It makes sense if:**

- you have a season of overlap with your current portal, so nothing depends on the new one on day one;
- you'll treat security as the main job, not an add-on: MFA, encryption, backups, a WISP;
- you're willing to test every client-facing flow yourself before a client sees it.

**Think twice if:**

- you want it done and never touched again: software needs security updates and occasional fixes when a vendor changes something;
- your busy season leaves no room for an occasional fix in March;
- you need team features, workflows or a large client base; that's where TaxDome and its competitors earn their price.

I'm running the 2027 filing season on the new portal with a few friendly clients first, then everyone. If you're a solo preparer thinking about the same thing, I'm happy to compare notes.
