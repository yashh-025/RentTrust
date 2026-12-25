-- =============================================================================
-- RentTrust Platform - Complete MySQL 8 Schema
-- Database: renttrust_db
-- Engine:   InnoDB (utf8mb4 / utf8mb4_unicode_ci)
-- Tables:   9 main tables matching server/db.js and docs/ERD.md
-- =============================================================================

CREATE DATABASE IF NOT EXISTS `renttrust_db`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `renttrust_db`;

-- -----------------------------------------------------------------------------
-- 1. users: Tenant, Owner, and Admin accounts, auth challenges, preferences
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(150) NOT NULL,
  `email` VARCHAR(254) NOT NULL,
  `phone` VARCHAR(32) NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('tenant', 'owner', 'admin') NOT NULL,
  `verification_status` ENUM('not_verified', 'pending_review', 'verified', 'rejected', 'action_required') NOT NULL DEFAULT 'not_verified',
  `verification_note` TEXT NULL,
  `rejection_reason` TEXT NULL,
  `verified_by` INT UNSIGNED NULL,
  `verified_at` DATETIME(3) NULL,
  `occupation` VARCHAR(150) NULL,
  `organization` VARCHAR(150) NULL,
  `current_address` VARCHAR(300) NULL,
  `profile_photo_url` VARCHAR(500) NULL,
  `subscription_plan` ENUM('standard', 'premium') NOT NULL DEFAULT 'standard',
  `notification_prefs_json` LONGTEXT NOT NULL,
  `pending_email` VARCHAR(254) NULL,
  `pending_phone` VARCHAR(32) NULL,
  `auth_challenges_json` LONGTEXT NOT NULL,
  `email_verified` TINYINT(1) NOT NULL DEFAULT 1,
  `phone_verified` TINYINT(1) NOT NULL DEFAULT 1,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_email` (`email`),
  KEY `idx_users_phone` (`phone`),
  KEY `idx_users_role` (`role`),
  KEY `idx_users_verified_by` (`verified_by`),
  CONSTRAINT `fk_users_verified_by`
    FOREIGN KEY (`verified_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 2. properties: Rental listings, availability, separate verification tier
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `properties` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `owner_id` INT UNSIGNED NOT NULL,
  `title` VARCHAR(180) NOT NULL,
  `slug` VARCHAR(220) NOT NULL,
  `locality` VARCHAR(100) NOT NULL,
  `city` VARCHAR(100) NOT NULL DEFAULT 'Pune',
  `address` VARCHAR(350) NOT NULL,
  `category` ENUM('Rentals', 'Rooms', 'Homes') NOT NULL,
  `property_type` VARCHAR(60) NOT NULL,
  `furnishing` ENUM('Unfurnished', 'Semi-furnished', 'Furnished') NOT NULL,
  `rent_monthly` INT UNSIGNED NOT NULL,
  `deposit` INT UNSIGNED NOT NULL DEFAULT 0,
  `area_sqft` INT UNSIGNED NULL DEFAULT 450,
  `bedrooms` TINYINT UNSIGNED NULL DEFAULT 1,
  `bathrooms` TINYINT UNSIGNED NULL DEFAULT 1,
  `floor_info` VARCHAR(100) NULL DEFAULT '2nd of 4 floors',
  `preferred_tenant` VARCHAR(120) NULL DEFAULT 'Any',
  `availability` ENUM('Available', 'Unavailable') NOT NULL DEFAULT 'Available',
  `verification_tier` ENUM('sample', 'pending', 'verified', 'rejected') NOT NULL DEFAULT 'sample',
  `verification_note` TEXT NULL,
  `image_url` VARCHAR(500) NOT NULL,
  `description` TEXT NOT NULL,
  `amenities_json` LONGTEXT NOT NULL,
  `contact_phone` VARCHAR(32) NULL,
  `contact_email` VARCHAR(254) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_properties_slug` (`slug`),
  KEY `idx_properties_owner` (`owner_id`),
  KEY `idx_properties_locality` (`locality`),
  KEY `idx_properties_tier` (`verification_tier`),
  KEY `idx_properties_availability` (`availability`),
  CONSTRAINT `fk_properties_owner`
    FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 3. verifications: Tenant/Owner identity KYC & separate Owner ownership proof
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `verifications` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `role` ENUM('tenant', 'owner') NOT NULL DEFAULT 'tenant',
  `verification_kind` ENUM('identity', 'ownership') NOT NULL DEFAULT 'identity',
  `property_id` INT UNSIGNED NULL,
  `legal_name` VARCHAR(150) NULL,
  `email` VARCHAR(254) NULL,
  `phone` VARCHAR(32) NULL,
  `occupation` VARCHAR(150) NULL,
  `organization` VARCHAR(150) NULL,
  `current_address` VARCHAR(300) NULL,
  `property_address` VARCHAR(350) NULL,
  `doc_type` VARCHAR(60) NOT NULL,
  `doc_number_masked` VARCHAR(64) NULL,
  `doc_number_encrypted` TEXT NULL,
  `original_filename` VARCHAR(255) NOT NULL,
  `stored_filename` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(120) NOT NULL,
  `size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `profile_photo_filename` VARCHAR(255) NULL,
  `profile_photo_mime` VARCHAR(120) NULL,
  `selfie_filename` VARCHAR(255) NULL,
  `selfie_mime` VARCHAR(120) NULL,
  `address_proof_filename` VARCHAR(255) NULL,
  `address_proof_mime` VARCHAR(120) NULL,
  `ownership_doc_filename` VARCHAR(255) NULL,
  `ownership_doc_mime` VARCHAR(120) NULL,
  `authorization_doc_filename` VARCHAR(255) NULL,
  `authorization_doc_mime` VARCHAR(120) NULL,
  `status` ENUM('not_verified', 'pending_review', 'verified', 'rejected', 'action_required') NOT NULL DEFAULT 'pending_review',
  `admin_remarks` TEXT NULL,
  `rejection_reason` TEXT NULL,
  `reviewed_by` INT UNSIGNED NULL,
  `reviewed_at` DATETIME(3) NULL,
  `submitted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_verifications_user` (`user_id`),
  KEY `idx_verifications_property` (`property_id`),
  KEY `idx_verifications_status` (`status`),
  KEY `idx_verifications_reviewed_by` (`reviewed_by`),
  CONSTRAINT `fk_verifications_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_verifications_property`
    FOREIGN KEY (`property_id`) REFERENCES `properties` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_verifications_reviewed_by`
    FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 4. bookings: Visit and tenancy booking requests and decisions
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `bookings` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `property_id` INT UNSIGNED NOT NULL,
  `tenant_id` INT UNSIGNED NOT NULL,
  `request_type` ENUM('visit', 'tenancy') NOT NULL DEFAULT 'visit',
  `move_in_date` VARCHAR(20) NULL,
  `duration_months` SMALLINT UNSIGNED NULL DEFAULT 11,
  `message` TEXT NULL,
  `status` ENUM('pending', 'approved', 'rejected', 'cancelled') NOT NULL DEFAULT 'pending',
  `owner_note` TEXT NULL,
  `decided_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_bookings_property` (`property_id`),
  KEY `idx_bookings_tenant` (`tenant_id`),
  KEY `idx_bookings_status` (`status`),
  CONSTRAINT `fk_bookings_property`
    FOREIGN KEY (`property_id`) REFERENCES `properties` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_bookings_tenant`
    FOREIGN KEY (`tenant_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 5. tenancy_proofs: Rental agreement/proof submissions and Admin verification
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `tenancy_proofs` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `booking_id` INT UNSIGNED NULL,
  `property_id` INT UNSIGNED NOT NULL,
  `tenant_id` INT UNSIGNED NOT NULL,
  `proof_type` VARCHAR(60) NOT NULL DEFAULT 'rental_agreement',
  `original_filename` VARCHAR(255) NOT NULL,
  `stored_filename` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(120) NOT NULL,
  `size_bytes` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `notes` TEXT NULL,
  `status` ENUM('pending_review', 'verified', 'rejected', 'action_required') NOT NULL DEFAULT 'pending_review',
  `admin_remarks` TEXT NULL,
  `rejection_reason` TEXT NULL,
  `reviewed_by` INT UNSIGNED NULL,
  `reviewed_at` DATETIME(3) NULL,
  `submitted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_proofs_booking` (`booking_id`),
  KEY `idx_proofs_property` (`property_id`),
  KEY `idx_proofs_tenant` (`tenant_id`),
  KEY `idx_proofs_status` (`status`),
  KEY `idx_proofs_reviewed_by` (`reviewed_by`),
  CONSTRAINT `fk_proofs_booking`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_proofs_property`
    FOREIGN KEY (`property_id`) REFERENCES `properties` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_proofs_tenant`
    FOREIGN KEY (`tenant_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_proofs_reviewed_by`
    FOREIGN KEY (`reviewed_by`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 6. reviews: Verified property & owner reviews with Admin moderation
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `reviews` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `property_id` INT UNSIGNED NOT NULL,
  `owner_id` INT UNSIGNED NULL,
  `tenant_id` INT UNSIGNED NOT NULL,
  `booking_id` INT UNSIGNED NULL,
  `tenancy_proof_id` INT UNSIGNED NULL,
  `target_type` ENUM('property', 'owner') NOT NULL DEFAULT 'property',
  `rating` TINYINT UNSIGNED NOT NULL,
  `owner_rating` TINYINT UNSIGNED NULL,
  `title` VARCHAR(160) NOT NULL,
  `comment` TEXT NOT NULL,
  `owner_review` TEXT NULL,
  `moderation_status` ENUM('pending', 'published', 'rejected') NOT NULL DEFAULT 'pending',
  `admin_note` TEXT NULL,
  `is_verified_stay` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_reviews_property` (`property_id`),
  KEY `idx_reviews_owner` (`owner_id`),
  KEY `idx_reviews_tenant` (`tenant_id`),
  KEY `idx_reviews_booking` (`booking_id`),
  KEY `idx_reviews_proof` (`tenancy_proof_id`),
  KEY `idx_reviews_moderation` (`moderation_status`),
  CONSTRAINT `chk_reviews_rating` CHECK (`rating` BETWEEN 1 AND 5),
  CONSTRAINT `chk_reviews_owner_rating` CHECK (`owner_rating` IS NULL OR `owner_rating` BETWEEN 1 AND 5),
  CONSTRAINT `fk_reviews_property`
    FOREIGN KEY (`property_id`) REFERENCES `properties` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_reviews_owner`
    FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_reviews_tenant`
    FOREIGN KEY (`tenant_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_reviews_booking`
    FOREIGN KEY (`booking_id`) REFERENCES `bookings` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `fk_reviews_proof`
    FOREIGN KEY (`tenancy_proof_id`) REFERENCES `tenancy_proofs` (`id`)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 7. subscriptions_payments: Standard/Premium plans, cash & online payments
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `subscriptions_payments` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `record_type` ENUM('subscription', 'payment') NOT NULL,
  `plan_name` VARCHAR(60) NULL,
  `billing_cycle` VARCHAR(30) NULL,
  `subscription_status` VARCHAR(40) NULL,
  `amount_inr` INT UNSIGNED NOT NULL DEFAULT 0,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'INR',
  `payment_method` VARCHAR(60) NULL,
  `payment_status` ENUM('pending', 'paid', 'failed', 'refunded') NOT NULL DEFAULT 'paid',
  `transaction_ref` VARCHAR(120) NULL,
  `receipt_number` VARCHAR(80) NULL,
  `description` VARCHAR(350) NULL,
  `valid_until` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_payments_user` (`user_id`),
  KEY `idx_payments_status` (`payment_status`),
  KEY `idx_payments_txn_ref` (`transaction_ref`),
  CONSTRAINT `fk_payments_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 8. notifications: Per-user notification feed and read/unread status
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` INT UNSIGNED NOT NULL,
  `type` ENUM('verification', 'booking', 'review', 'payment', 'system') NOT NULL DEFAULT 'system',
  `title` VARCHAR(160) NOT NULL,
  `message` TEXT NOT NULL,
  `link` VARCHAR(255) NULL,
  `is_read` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `idx_notifications_user` (`user_id`),
  KEY `idx_notifications_user_read` (`user_id`, `is_read`),
  CONSTRAINT `fk_notifications_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- -----------------------------------------------------------------------------
-- 9. favourites: Tenant saved properties (composite PK prevents duplicates)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `favourites` (
  `user_id` INT UNSIGNED NOT NULL,
  `property_id` INT UNSIGNED NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`user_id`, `property_id`),
  KEY `idx_favourites_property` (`property_id`),
  CONSTRAINT `fk_favourites_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `fk_favourites_property`
    FOREIGN KEY (`property_id`) REFERENCES `properties` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
