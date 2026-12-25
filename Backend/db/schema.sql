CREATE DATABASE IF NOT EXISTS renttrust
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE renttrust;

CREATE TABLE IF NOT EXISTS `USER` (
    user_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(254) NOT NULL,
    mobile_number CHAR(10) NULL,
    role VARCHAR(20) NOT NULL,
    account_status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id),
    UNIQUE KEY uq_user_email (email)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS OWNER_PROFILE (
    owner_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id INT UNSIGNED NOT NULL,
    address TEXT NOT NULL,
    verification_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    PRIMARY KEY (owner_id),
    UNIQUE KEY uq_owner_profile_user (user_id),
    CONSTRAINT fk_owner_profile_user
        FOREIGN KEY (user_id) REFERENCES `USER` (user_id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS PROPERTY (
    property_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    owner_id INT UNSIGNED NOT NULL,
    property_title VARCHAR(150) NOT NULL,
    property_type ENUM('ROOM', '1RK', '1BHK', '2BHK') NOT NULL,
    location VARCHAR(255) NOT NULL,
    address TEXT NOT NULL,
    monthly_rent DECIMAL(12, 2) NOT NULL,
    security_deposit DECIMAL(12, 2) NOT NULL,
    furnishing ENUM('FURNISHED', 'SEMI_FURNISHED', 'UNFURNISHED') NULL,
    facilities JSON NULL,
    listing_type ENUM('STANDARD', 'PREMIUM') NOT NULL DEFAULT 'STANDARD',
    verification_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    availability_status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_updated TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (property_id),
    KEY idx_property_owner_created (owner_id, created_at),
    KEY idx_property_listing (verification_status, availability_status),
    CONSTRAINT fk_property_owner
        FOREIGN KEY (owner_id) REFERENCES OWNER_PROFILE (owner_id)
        ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS BOOKING_REQUEST (
    booking_request_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    property_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (booking_request_id),
    KEY idx_booking_request_property (property_id),
    CONSTRAINT fk_booking_request_property
        FOREIGN KEY (property_id) REFERENCES PROPERTY (property_id)
        ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS TENANCY_PROOF (
    proof_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    property_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (proof_id),
    KEY idx_tenancy_proof_property (property_id),
    CONSTRAINT fk_tenancy_proof_property
        FOREIGN KEY (property_id) REFERENCES PROPERTY (property_id)
        ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS REVIEW (
    review_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    proof_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (review_id),
    KEY idx_review_proof (proof_id),
    CONSTRAINT fk_review_tenancy_proof
        FOREIGN KEY (proof_id) REFERENCES TENANCY_PROOF (proof_id)
        ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS FAVORITE (
    favorite_id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    property_id INT UNSIGNED NOT NULL,
    PRIMARY KEY (favorite_id),
    KEY idx_favorite_property (property_id),
    CONSTRAINT fk_favorite_property
        FOREIGN KEY (property_id) REFERENCES PROPERTY (property_id)
        ON DELETE RESTRICT
) ENGINE=InnoDB;
