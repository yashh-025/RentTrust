# RentTrust — Entity Relationship Diagram (9-Table Live Schema)

This ERD reflects the live SQLite schema in `server/db.js` (**exact 9 tables**), aligned with the original Miro ERD (`USER`, `OWNER_PROFILE`, `TENANT_PROFILE`, `PROPERTY`, `FAVORITE`, `BOOKING_REQUEST`, `TENANCY_PROOF`, `REVIEW`) while supporting multi-document KYC history, masked/encrypted IDs, **Notifications**, and **Subscriptions & Payments**.

```mermaid
erDiagram
    users ||--o{ verifications : "submits KYC / ownership proof"
    users ||--o{ verifications : "reviewed_by (admin)"
    users ||--o{ users : "verified_by (admin)"
    users ||--o{ properties : "owns (owner_id)"
    users ||--o{ bookings : "requests (tenant_id)"
    users ||--o{ tenancy_proofs : "submits (tenant_id)"
    users ||--o{ tenancy_proofs : "reviewed_by (admin)"
    users ||--o{ reviews : "writes (tenant_id)"
    users ||--o{ reviews : "receives (owner_id)"
    users ||--o{ subscriptions_payments : "holds / pays"
    users ||--o{ notifications : "receives"
    users ||--o{ favourites : "saves"

    properties ||--o{ verifications : "ownership proof (property_id)"
    properties ||--o{ bookings : "receives"
    properties ||--o{ tenancy_proofs : "verifies stay"
    properties ||--o{ reviews : "gets reviewed"
    properties ||--o{ favourites : "saved in"

    bookings ||--o{ tenancy_proofs : "links optional proof"
    bookings ||--o{ reviews : "validates eligibility"
    tenancy_proofs ||--o{ reviews : "validates eligibility"

    users {
        INTEGER id PK
        TEXT name
        TEXT email UK
        TEXT phone
        TEXT password_hash
        TEXT role "tenant | owner | admin"
        TEXT verification_status "not_verified | pending_review | verified | rejected | action_required"
        TEXT verification_note
        TEXT rejection_reason
        INTEGER verified_by FK "users.id (admin)"
        TEXT verified_at
        TEXT occupation
        TEXT organization
        TEXT current_address
        TEXT profile_photo_url
        TEXT subscription_plan "standard | premium"
        TEXT notification_prefs_json
        TEXT pending_email
        TEXT pending_phone
        TEXT auth_challenges_json "hashed OTPs & reset tokens"
        INTEGER email_verified
        INTEGER phone_verified
        INTEGER is_active
        TEXT created_at
        TEXT updated_at
    }

    verifications {
        INTEGER id PK
        INTEGER user_id FK "users.id"
        TEXT role "tenant | owner"
        TEXT verification_kind "identity | ownership"
        INTEGER property_id FK "properties.id (optional)"
        TEXT legal_name
        TEXT email
        TEXT phone
        TEXT occupation
        TEXT organization
        TEXT current_address
        TEXT property_address
        TEXT doc_type "aadhaar | passport | driving_licence | voter_id | ownership_deed"
        TEXT doc_number_masked
        TEXT doc_number_encrypted "AES-256-GCM"
        TEXT original_filename
        TEXT stored_filename
        TEXT mime_type
        INTEGER size_bytes
        TEXT profile_photo_filename
        TEXT profile_photo_mime
        TEXT selfie_filename
        TEXT selfie_mime
        TEXT address_proof_filename
        TEXT address_proof_mime
        TEXT ownership_doc_filename
        TEXT ownership_doc_mime
        TEXT authorization_doc_filename
        TEXT authorization_doc_mime
        TEXT status "not_verified | pending_review | verified | rejected | action_required"
        TEXT admin_remarks
        TEXT rejection_reason
        INTEGER reviewed_by FK "users.id (admin)"
        TEXT reviewed_at
        TEXT submitted_at
    }

    properties {
        INTEGER id PK
        INTEGER owner_id FK "users.id"
        TEXT title
        TEXT slug UK
        TEXT locality
        TEXT city
        TEXT address
        TEXT category "Rentals | Rooms | Homes"
        TEXT property_type
        TEXT furnishing "Unfurnished | Semi-furnished | Furnished"
        INTEGER rent_monthly
        INTEGER deposit
        INTEGER area_sqft
        INTEGER bedrooms
        INTEGER bathrooms
        TEXT floor_info
        TEXT preferred_tenant
        TEXT availability "Available | Unavailable"
        TEXT verification_tier "sample | pending | verified | rejected"
        TEXT verification_note
        TEXT image_url
        TEXT description
        TEXT amenities_json
        TEXT contact_phone
        TEXT contact_email
        TEXT created_at
        TEXT updated_at
    }

    bookings {
        INTEGER id PK
        INTEGER property_id FK "properties.id"
        INTEGER tenant_id FK "users.id"
        TEXT request_type "visit | tenancy"
        TEXT move_in_date
        INTEGER duration_months
        TEXT message
        TEXT status "pending | approved | rejected | cancelled"
        TEXT owner_note
        TEXT decided_at
        TEXT created_at
    }

    tenancy_proofs {
        INTEGER id PK
        INTEGER booking_id FK "bookings.id (optional)"
        INTEGER property_id FK "properties.id"
        INTEGER tenant_id FK "users.id"
        TEXT proof_type
        TEXT original_filename
        TEXT stored_filename
        TEXT mime_type
        INTEGER size_bytes
        TEXT notes
        TEXT status "pending_review | verified | rejected | action_required"
        TEXT admin_remarks
        TEXT rejection_reason
        INTEGER reviewed_by FK "users.id (admin)"
        TEXT reviewed_at
        TEXT submitted_at
    }

    reviews {
        INTEGER id PK
        INTEGER property_id FK "properties.id"
        INTEGER owner_id FK "users.id"
        INTEGER tenant_id FK "users.id"
        INTEGER booking_id FK "bookings.id (optional)"
        INTEGER tenancy_proof_id FK "tenancy_proofs.id (optional)"
        TEXT target_type "property | owner"
        INTEGER rating "1-5"
        INTEGER owner_rating "1-5 (optional combined)"
        TEXT title
        TEXT comment
        TEXT owner_review "optional combined"
        TEXT moderation_status "pending | published | rejected"
        TEXT admin_note
        INTEGER is_verified_stay
        TEXT created_at
    }

    subscriptions_payments {
        INTEGER id PK
        INTEGER user_id FK "users.id"
        TEXT record_type "subscription | payment"
        TEXT plan_name
        TEXT billing_cycle
        TEXT subscription_status
        INTEGER amount_inr
        TEXT currency
        TEXT payment_method
        TEXT payment_status "pending | paid | failed | refunded"
        TEXT transaction_ref
        TEXT receipt_number
        TEXT description
        TEXT valid_until
        TEXT created_at
    }

    notifications {
        INTEGER id PK
        INTEGER user_id FK "users.id"
        TEXT type "verification | booking | review | payment | system"
        TEXT title
        TEXT message
        TEXT link
        INTEGER is_read
        TEXT created_at
    }

    favourites {
        INTEGER user_id PK, FK "users.id"
        INTEGER property_id PK, FK "properties.id"
        TEXT created_at
    }
```

## Mapping from Original Miro ERD (8 Entities) → Live DB (9 Tables)

| Miro ERD Entity | Live SQLite Table | Notes |
|---|---|---|
| `USER` | `users` | Includes `updated_at`, hashed OTP/reset challenges (`auth_challenges_json`), and `notification_prefs_json`. |
| `OWNER_PROFILE` | `users` + `verifications` | Identity KYC (`verification_kind = 'identity'`) and ownership proof (`verification_kind = 'ownership'`) kept separate with resubmission history & encrypted Aadhaar. |
| `TENANT_PROFILE` | `users` + `verifications` | Occupation, organization, address, profile photo, selfie, ID proof, address proof, and admin review history. |
| `PROPERTY` | `properties` | `availability` flips to `Unavailable` automatically when a `tenancy` booking is approved; `verification_tier` stays separate from owner KYC. |
| `FAVORITE` | `favourites` | Composite primary key `(user_id, property_id)` prevents duplicate saves. |
| `BOOKING_REQUEST` | `bookings` | Supports both `visit` and `tenancy` requests, `status`, `owner_note`, and `decided_at`. |
| `TENANCY_PROOF` | `tenancy_proofs` | Linked optionally to `bookings`, verified by Admin before enabling reviews. |
| `REVIEW` | `reviews` | Includes direct `owner_id`, `tenancy_proof_id`, optional `owner_rating`, and optional `owner_review` so property and owner feedback can be submitted together in one verified review row. |
| *(Added for Dashboard)* | `subscriptions_payments` | Tracks Standard/Premium subscriptions, sandbox transactions, and printable receipt numbers. |
| *(Added for Dashboard)* | `notifications` | Tracks per-user unread/read alerts across verification, bookings, reviews, payments, and security. |
