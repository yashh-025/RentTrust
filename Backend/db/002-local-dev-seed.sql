USE renttrust;

INSERT INTO `USER` (name, email, mobile_number, role)
VALUES ('Local Development Owner', 'owner@renttrust.local', '5550101000', 'OWNER')
ON DUPLICATE KEY UPDATE user_id = LAST_INSERT_ID(user_id);

SET @local_dev_user_id = LAST_INSERT_ID();

INSERT INTO OWNER_PROFILE (user_id, address)
VALUES (@local_dev_user_id, 'Local development address')
ON DUPLICATE KEY UPDATE owner_id = LAST_INSERT_ID(owner_id);

SET @local_dev_owner_id = LAST_INSERT_ID();

INSERT INTO PROPERTY (
    owner_id,
    property_title,
    property_type,
    location,
    address,
    monthly_rent,
    security_deposit,
    furnishing,
    facilities,
    listing_type,
    verification_status,
    availability_status
)
SELECT
    @local_dev_owner_id,
    'Local Development Flat',
    '1BHK',
    'Pune',
    'Local development address',
    12000.00,
    24000.00,
    'SEMI_FURNISHED',
    JSON_ARRAY('Parking', 'Water supply'),
    'STANDARD',
    'APPROVED',
    'AVAILABLE'
WHERE NOT EXISTS (
    SELECT 1
    FROM PROPERTY
    WHERE owner_id = @local_dev_owner_id
      AND property_title = 'Local Development Flat'
);
