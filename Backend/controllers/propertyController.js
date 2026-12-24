
const db = require("../config/db");

// Get all properties
const getAllProperties = (req, res) => {

    const sql = "SELECT * FROM PROPERTY";

    db.query(sql, (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error fetching properties",
                error: err.message
            });
        }

        res.status(200).json({
            message: "Properties fetched successfully",
            total: result.length,
            properties: result
        });
    });
};

module.exports = {
    getAllProperties
};

// Get approved and available properties
const getAvailableProperties = (req, res) => {

    const sql = `
        SELECT * FROM PROPERTY
        WHERE verification_status = 'APPROVED'
        AND availability_status = 'AVAILABLE'
    `;

    db.query(sql, (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error fetching available properties",
                error: err.message
            });
        }

        res.status(200).json({
            message: "Available properties fetched successfully",
            total: result.length,
            properties: result
        });
    });
};

// Get property by ID
const getPropertyById = (req, res) => {

    const propertyId = req.params.id;

    const sql = "SELECT * FROM PROPERTY WHERE property_id = ?";

    db.query(sql, [propertyId], (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error fetching property",
                error: err.message
            });
        }

        if (result.length === 0) {
            return res.status(404).json({
                message: "Property not found"
            });
        }

        res.status(200).json({
            message: "Property fetched successfully",
            property: result[0]
        });
    });
};

// Search and filter properties
const getFilteredProperties = (req, res) => {

    const { location, property_type, minRent, maxRent } = req.query;

    let sql = `
        SELECT * FROM PROPERTY
        WHERE verification_status = 'APPROVED'
        AND availability_status = 'AVAILABLE'
    `;

    const values = [];

    // Filter by location
    if (location) {
        sql += " AND location LIKE ?";
        values.push(`%${location}%`);
    }

    // Filter by property type
    if (property_type) {
        sql += " AND property_type = ?";
        values.push(property_type);
    }

    // Filter by minimum rent
    if (minRent !== undefined) {
        if (minRent === "" || !Number.isFinite(Number(minRent)) || Number(minRent) < 0) {
            return res.status(400).json({
                message: "Please enter a valid minimum rent"
            });
        }

        sql += " AND monthly_rent >= ?";
        values.push(Number(minRent));
    }

    // Filter by maximum rent
    if (maxRent !== undefined) {
        if (maxRent === "" || !Number.isFinite(Number(maxRent)) || Number(maxRent) < 0) {
            return res.status(400).json({
                message: "Please enter a valid maximum rent"
            });
        }

        sql += " AND monthly_rent <= ?";
        values.push(Number(maxRent));
    }

    if (minRent !== undefined && maxRent !== undefined &&
        Number(minRent) > Number(maxRent)) {
        return res.status(400).json({
            message: "Minimum rent cannot be greater than maximum rent"
        });
    }

    db.query(sql, values, (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error filtering properties",
                error: err.message
            });
        }

        res.status(200).json({
            message: "Properties filtered successfully",
            total: result.length,
            properties: result
        });
    });
};

// Add new property
const addProperty = (req, res) => {

    const {
        owner_id,
        property_title,
        property_type,
        location,
        address,
        monthly_rent,
        security_deposit,
        furnishing,
        facilities,
        listing_type
    } = req.body;

    // Validate required fields
    if (
        !owner_id ||
        !property_title ||
        !property_type ||
        !location ||
        !address ||
        monthly_rent === undefined ||
        security_deposit === undefined
    ) {
        return res.status(400).json({
            message: "Please provide all required property details"
        });
    }

    // Validate owner ID
    if (!Number.isInteger(Number(owner_id)) || Number(owner_id) <= 0) {
        return res.status(400).json({
            message: "Invalid owner ID"
        });
    }

    // Validate property type
    const validTypes = ["ROOM", "1RK", "1BHK", "2BHK"];

    if (!validTypes.includes(property_type)) {
        return res.status(400).json({
            message: "Invalid property type"
        });
    }

    // Validate rent and deposit
    if (
        !Number.isFinite(Number(monthly_rent)) ||
        Number(monthly_rent) <= 0 ||
        !Number.isFinite(Number(security_deposit)) ||
        Number(security_deposit) < 0
    ) {
        return res.status(400).json({
            message: "Invalid rent or security deposit"
        });
    }

    // Validate furnishing
    const validFurnishing = [
        "FURNISHED",
        "SEMI_FURNISHED",
        "UNFURNISHED"
    ];

    if (furnishing && !validFurnishing.includes(furnishing)) {
        return res.status(400).json({
            message: "Invalid furnishing type"
        });
    }

    // Validate listing type
    const validListingTypes = ["STANDARD", "PREMIUM"];

    if (listing_type && !validListingTypes.includes(listing_type)) {
        return res.status(400).json({
            message: "Invalid listing type"
        });
    }

    const sql = `
        INSERT INTO PROPERTY
        (
            owner_id,
            property_title,
            property_type,
            location,
            address,
            monthly_rent,
            security_deposit,
            furnishing,
            facilities,
            listing_type
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    const values = [
        Number(owner_id),
        property_title,
        property_type,
        location,
        address,
        Number(monthly_rent),
        Number(security_deposit),
        furnishing || null,
        facilities ? JSON.stringify(facilities) : null,
        listing_type || "STANDARD"
    ];

    db.query(sql, values, (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error adding property",
                error: err.message
            });
        }

        res.status(201).json({
            message: "Property added successfully. Waiting for admin approval.",
            property_id: result.insertId,
            verification_status: "PENDING",
            availability_status: "AVAILABLE"
        });
    });
};


// Update property details
const updateProperty = (req, res) => {

    const propertyId = Number(req.params.id);
    const ownerId = Number(req.params.ownerId);

    const {
        property_title,
        property_type,
        location,
        address,
        monthly_rent,
        security_deposit,
        furnishing,
        facilities
    } = req.body;

    // Validate IDs
    if (
        !Number.isInteger(propertyId) || propertyId <= 0 ||
        !Number.isInteger(ownerId) || ownerId <= 0
    ) {
        return res.status(400).json({
            message: "Invalid property ID or owner ID"
        });
    }

    const updates = [];
    const values = [];

    // Property title
    if (property_title !== undefined) {
        if (typeof property_title !== "string" || !property_title.trim() || property_title.length > 150) {
            return res.status(400).json({
                message: "Invalid property title"
            });
        }
        updates.push("property_title = ?");
        values.push(property_title.trim());
    }

    // Property type
    if (property_type !== undefined) {
        const validTypes = ["ROOM", "1RK", "1BHK", "2BHK"];

        if (!validTypes.includes(property_type)) {
            return res.status(400).json({
                message: "Invalid property type"
            });
        }

        updates.push("property_type = ?");
        values.push(property_type);
    }

    // Location
    if (location !== undefined) {
        if (typeof location !== "string" || !location.trim()) {
            return res.status(400).json({
                message: "Invalid location"
            });
        }
        updates.push("location = ?");
        values.push(location.trim());
    }

    // Address
    if (address !== undefined) {
        if (typeof address !== "string" || !address.trim()) {
            return res.status(400).json({
                message: "Invalid address"
            });
        }
        updates.push("address = ?");
        values.push(address.trim());
    }

    // Monthly rent
    if (monthly_rent !== undefined) {
        if (
            monthly_rent === "" ||
            !Number.isFinite(Number(monthly_rent)) ||
            Number(monthly_rent) <= 0
        ) {
            return res.status(400).json({
                message: "Monthly rent must be greater than zero"
            });
        }

        updates.push("monthly_rent = ?");
        values.push(Number(monthly_rent));
    }

    // Security deposit
    if (security_deposit !== undefined) {
        if (
            security_deposit === "" ||
            !Number.isFinite(Number(security_deposit)) ||
            Number(security_deposit) < 0
        ) {
            return res.status(400).json({
                message: "Security deposit cannot be negative"
            });
        }

        updates.push("security_deposit = ?");
        values.push(Number(security_deposit));
    }

    // Furnishing
    if (furnishing !== undefined) {
        const validFurnishing = [
            "FURNISHED",
            "SEMI_FURNISHED",
            "UNFURNISHED"
        ];

        if (
            furnishing !== null &&
            !validFurnishing.includes(furnishing)
        ) {
            return res.status(400).json({
                message: "Invalid furnishing type"
            });
        }

        updates.push("furnishing = ?");
        values.push(furnishing);
    }

    // Facilities
    if (facilities !== undefined) {
        if (
            facilities !== null &&
            (!Array.isArray(facilities) ||
             !facilities.every(item => typeof item === "string"))
        ) {
            return res.status(400).json({
                message: "Facilities must be an array of strings or null"
            });
        }

        updates.push("facilities = ?");
        values.push(
            facilities === null ? null : JSON.stringify(facilities)
        );
    }

    // Check whether any field was provided
    if (updates.length === 0) {
        return res.status(400).json({
            message: "Please provide at least one property detail to update"
        });
    }

    // Update last_updated automatically
    updates.push("last_updated = CURDATE()");

    // Check property ownership
    const checkSql = `
        SELECT property_id
        FROM PROPERTY
        WHERE property_id = ? AND owner_id = ?
    `;

    db.query(checkSql, [propertyId, ownerId], (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error checking property",
                error: err.message
            });
        }

        if (result.length === 0) {
            return res.status(404).json({
                message: "Property not found or does not belong to this owner"
            });
        }

        const sql = `
            UPDATE PROPERTY
            SET ${updates.join(", ")}
            WHERE property_id = ? AND owner_id = ?
        `;

        values.push(propertyId, ownerId);

        db.query(sql, values, (err, updateResult) => {

            if (err) {
                return res.status(500).json({
                    message: "Error updating property",
                    error: err.message
                });
            }

            res.status(200).json({
                message: "Property updated successfully",
                property_id: propertyId,
                updated_fields: updates.length - 1
            });
        });
    });
};


// Delete property
const deleteProperty = (req, res) => {

    const propertyId = Number(req.params.id);
    const ownerId = Number(req.params.ownerId);

    // Validate IDs
    if (
        !Number.isInteger(propertyId) || propertyId <= 0 ||
        !Number.isInteger(ownerId) || ownerId <= 0
    ) {
        return res.status(400).json({
            message: "Invalid property ID or owner ID"
        });
    }

    // Check property ownership
    const checkSql = `
        SELECT property_id
        FROM PROPERTY
        WHERE property_id = ? AND owner_id = ?
    `;

    db.query(checkSql, [propertyId, ownerId], (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error checking property",
                error: err.message
            });
        }

        if (result.length === 0) {
            return res.status(404).json({
                message: "Property not found or does not belong to this owner"
            });
        }

        // Check related records
        const dependencySql = `
            SELECT
                (SELECT COUNT(*)
                 FROM BOOKING_REQUEST
                 WHERE property_id = ?) AS booking_count,

                (SELECT COUNT(*)
                 FROM REVIEW r
                 INNER JOIN TENANCY_PROOF tp
                 ON r.proof_id = tp.proof_id
                 WHERE tp.property_id = ?) AS review_count,

                (SELECT COUNT(*)
                 FROM FAVORITE
                 WHERE property_id = ?) AS favorite_count
        `;

        db.query(
            dependencySql,
            [propertyId, propertyId, propertyId],
            (err, dependencyResult) => {

                if (err) {
                    return res.status(500).json({
                        message: "Error checking related records",
                        error: err.message
                    });
                }

                const records = dependencyResult[0];

                if (
                    records.booking_count > 0 ||
                    records.review_count > 0 ||
                    records.favorite_count > 0
                ) {
                    return res.status(409).json({
                        message: "Cannot delete property because it has related booking, review, or favorite records"
                    });
                }

                // Delete property
                const deleteSql = `
                    DELETE FROM PROPERTY
                    WHERE property_id = ? AND owner_id = ?
                `;

                db.query(
                    deleteSql,
                    [propertyId, ownerId],
                    (err, deleteResult) => {

                        if (err) {
                            return res.status(409).json({
                                message: "Property cannot be deleted because related records exist",
                                error: err.message
                            });
                        }

                        res.status(200).json({
                            message: "Property deleted successfully",
                            property_id: propertyId
                        });
                    }
                );
            }
        );
    });
};

module.exports = {
    getAllProperties,
    getPropertyById,
    getAvailableProperties,
    getFilteredProperties,
    addProperty,
    updateProperty,
    deleteProperty
};