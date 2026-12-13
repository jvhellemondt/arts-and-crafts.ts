# Session 7: Aggregate, Command, and Policy Structures

## Purpose

Define the precise command/event/policy structures for each bounded context, with full preconditions, emitted events, and the policies that react to them. This session bridges the domain model and the implementation — everything agreed here maps directly to code.

## Participants

- **Tech Lead**
- **Domain Expert**
- **Product Owner**

## Key Discoveries

- Preconditions on commands (the "specifications") split naturally into two types: **aggregate-level** (does the state allow this command?) and **domain-level** (does the broader domain allow this command?). Keeping them separate makes each independently testable.
- Policies that cross context boundaries are modelled as **integration event reactions** — the upstream context publishes an event; the downstream context subscribes and issues a command to its own aggregate. No context writes to another context's aggregate.
- **Side effects are policies, not part of the decision.** A command's decide step returns only events or a rejection. Sending an email or listing a member in the registry is a policy that reacts to the emitted event — "whenever `MembershipOpened`, send a verification email" — and decides nothing itself.
- **Rejection reasons are first-class domain types**, not generic error strings. Each rejection carries enough context for the API layer to return a meaningful, actionable response.

## Membership BC — Full Command Catalogue

### `OpenMembership`

| Field | Value |
|-------|-------|
| **Payload** | `name: Name`, `email: Email` |
| **Preconditions** | No membership exists for this identity |
| **Emits** | `MembershipOpened` |
| **Policies** | `SendVerificationEmail(email, verificationToken)` on `MembershipOpened` |
| **Rejections** | `MembershipAlreadyExists` |

### `VerifyEmail`

| Field | Value |
|-------|-------|
| **Payload** | `membershipId: MembershipId`, `token: VerificationToken` |
| **Preconditions** | Membership must exist; must not be closed; token must match the current verification token |
| **Emits** | `EmailVerified(verifiedAt: SignedAt)` |
| **Policies** | none |
| **Rejections** | `MembershipNotFound`, `MembershipClosed`, `TokenMismatch` |

### `AcceptTermsOfService`

| Field | Value |
|-------|-------|
| **Payload** | `membershipId: MembershipId`, `version: TosVersion`, `signedAt: SignedAt` |
| **Preconditions** | Membership must exist; must not be closed; TOS version must be known |
| **Emits** | `TermsOfServiceAccepted(version, signedAt)` |
| **Policies** | none |
| **Rejections** | `MembershipNotFound`, `MembershipClosed`, `UnknownTosVersion` |

### `ActivateMembership`

| Field | Value |
|-------|-------|
| **Payload** | `membershipId: MembershipId` |
| **Preconditions** | Membership must exist; must not be closed; must not already be active; email must be verified; ToS must be accepted |
| **Emits** | `MembershipActivated` |
| **Policies** | `SendWelcomeMail(email, name)`, `ListMemberInRegistry(membershipId, name, email)` on `MembershipActivated` |
| **Rejections** | `MembershipNotFound`, `MembershipClosed`, `MembershipAlreadyActive`, `EmailNotVerified`, `TermsNotAccepted` |

### `ChangeEmail`

| Field | Value |
|-------|-------|
| **Payload** | `membershipId: MembershipId`, `newEmail: Email` |
| **Preconditions** | Membership must exist; must not be closed |
| **Emits** | `EmailChanged(newEmail)`, `EmailVerificationInvalidated` |
| **Policies** | `SendVerificationEmail(newEmail, verificationToken)` on `EmailChanged` |
| **Rejections** | `MembershipNotFound`, `MembershipClosed` |

### `ChangeAddress`

| Field | Value |
|-------|-------|
| **Payload** | `membershipId: MembershipId`, `address: Address` |
| **Preconditions** | Membership must exist; must not be closed |
| **Emits** | `AddressChanged(address)` |
| **Policies** | none |
| **Rejections** | `MembershipNotFound`, `MembershipClosed` |

### `SuspendMembership`

| Field | Value |
|-------|-------|
| **Payload** | `membershipId: MembershipId`, `reason: SuspensionReason` |
| **Preconditions** | Membership must exist; must be in `open` or `active` state; caller must be an authorised system (Payments or Conduct BC) |
| **Emits** | `MembershipSuspended(reason, suspendedAt)` |
| **Policies** | `SendSuspensionNotice(email, reason)` on `MembershipSuspended` |
| **Rejections** | `MembershipNotFound`, `MembershipAlreadySuspended`, `MembershipClosed`, `NotAuthorised` |

### `ReinstateMembership`

| Field | Value |
|-------|-------|
| **Payload** | `membershipId: MembershipId` |
| **Preconditions** | Membership must be in `suspended` state |
| **Emits** | `MemberReinstated` |
| **Policies** | `SendReinstatementNotice(email)` on `MemberReinstated` |
| **Rejections** | `MembershipNotFound`, `MembershipNotSuspended` |

### `CloseMembership`

| Field | Value |
|-------|-------|
| **Payload** | `membershipId: MembershipId` |
| **Preconditions** | Membership must exist; must not already be closed |
| **Emits** | `MembershipClosed` |
| **Policies** | `SendClosureNotice(email)`, `RemoveMemberFromRegistry(membershipId, after: 30 days)` on `MembershipClosed` |
| **Rejections** | `MembershipNotFound`, `MembershipAlreadyClosed` |

---

## Key Policies

### Within Membership BC

| Trigger | Policy | Action |
|---------|--------|--------|
| `MembershipOpened` | `SendVerificationEmail` | Send the verification email |
| `EmailChanged` | Invalidate verification | Emit `EmailVerificationInvalidated` in same decide step |
| `EmailChanged` | `SendVerificationEmail` | Send the verification email to the new address |
| `MembershipActivated` | Onboard member | `SendWelcomeMail`, `ListMemberInRegistry` |
| `MembershipClosed` | Offboard member | `SendClosureNotice`, `RemoveMemberFromRegistry` |

### Cross-Context Policies

| Source event | Source BC | Target BC | Action |
|-------------|----------|----------|--------|
| `SanctionIssued` | Conduct | Membership | Issue `SuspendMembership` command (via ACL) |
| `AppealDecided` (upheld) | Conduct | Membership | Issue `ReinstateMembership` command (via ACL) |
| `PaymentFailed` ×3 | Payments | Membership | Issue `SuspendMembership` command |
| `SubscriptionRenewed` | Payments | Membership | Issue `RenewMembership` command |
| `MembershipActivated` | Membership | CPD | Create initial `CPDRecord` for current period |
| `MembershipClosed` | Membership | Accreditation | Issue `RevokeCertification` for all active certs |
| `CertificationAwarded` | Accreditation | Public Registry | Update `MemberProfile` with certification badge |

---

## Membership BC — State Machine

```mermaid
stateDiagram-v2
    [*] --> initial

    initial --> open : MembershipOpened

    open --> open : EmailVerified\nEmailVerificationInvalidated\nTermsOfServiceAccepted\nEmailChanged\nAddressChanged
    open --> active : MembershipActivated
    open --> closed : MembershipClosed

    active --> active : EmailChanged\nAddressChanged\nMembershipRenewed
    active --> suspended : MembershipSuspended
    active --> closed : MembershipClosed

    suspended --> active : MemberReinstated
    suspended --> closed : MembershipClosed

    closed --> [*]
```

## Contested Areas & Alternatives Considered

| Area | Alternative A | Alternative B | Decision |
|------|--------------|--------------|---------|
| Rejection types | Generic `Error` with string message | Typed rejections per command | **Typed rejections** — enables precise API error responses and exhaustive handling in tests |
| `ActivateMembership` preconditions | Check in handler before calling decide | Check inside decide function | **Inside decide** — keeps business rules in the pure function; handler deals only with I/O |
| Cross-context commands | Direct method calls between BC handlers | Integration events + ACL adapters | **Integration events** — preserves autonomy; each BC controls its own write path |
| `SuspendMembership` authorisation | No authorisation check (trust callers) | Caller identity embedded in command metadata | **Caller identity in metadata** — commands carry `source` in metadata; decide rejects unauthorised sources |

## What This Led To

With command structures formalised, the team ran a Value Stream Mapping exercise to identify where automation reduces manual effort and wait time. See `08-value-stream-mapping.md`.
