
const db = require("../config/db");

// GET Owner Profile
const getOwnerProfile = (req, res) => {

    const ownerId = Number(req.params.ownerId);

    if (!Number.isInteger(ownerId) || ownerId <= 0) {
        return res.status(400).json({
            message: "Invalid owner ID"
        });
    }

    const sql = `
        SELECT
            op.owner_id,
            op.user_id,
            u.name,
            u.email,
            u.mobile_number,
            op.address,
            op.verification_status,
            u.account_status,
            u.created_at
        FROM OWNER_PROFILE op
        INNER JOIN USER u
            ON op.user_id = u.user_id
        WHERE op.owner_id = ?
          AND u.role = 'OWNER'
    `;

    db.query(sql, [ownerId], (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error fetching owner profile",
                error: err.message
            });
        }

        if (result.length === 0) {
            return res.status(404).json({
                message: "Owner not found"
            });
        }

        res.status(200).json({
            message: "Owner profile fetched successfully",
            owner: result[0]
        });
    });
};


// UPDATE Owner Profile
const updateOwnerProfile = (req, res) => {

    const ownerId = Number(req.params.ownerId);

    const { name, mobile_number, address } = req.body;

    // Validate owner ID
    if (!Number.isInteger(ownerId) || ownerId <= 0) {
        return res.status(400).json({
            message: "Invalid owner ID"
        });
    }

    // Validate request body
    if (
        name === undefined &&
        mobile_number === undefined &&
        address === undefined
    ) {
        return res.status(400).json({
            message: "Please provide at least one field to update"
        });
    }

    if (name !== undefined &&
        (typeof name !== "string" || !name.trim())) {
        return res.status(400).json({
            message: "Invalid name"
        });
    }

    if (mobile_number !== undefined &&
        !/^[0-9]{10}$/.test(String(mobile_number))) {
        return res.status(400).json({
            message: "Mobile number must contain exactly 10 digits"
        });
    }

    if (address !== undefined &&
        (typeof address !== "string" || !address.trim())) {
        return res.status(400).json({
            message: "Invalid address"
        });
    }

    // Check owner
    const checkSql = `
        SELECT user_id
        FROM OWNER_PROFILE
        WHERE owner_id = ?
    `;

    db.query(checkSql, [ownerId], (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error checking owner",
                error: err.message
            });
        }

        if (result.length === 0) {
            return res.status(404).json({
                message: "Owner not found"
            });
        }

        const userId = result[0].user_id;

        // Update USER table
        const userFields = [];
        const userValues = [];

        if (name !== undefined) {
            userFields.push("name = ?");
            userValues.push(name.trim());
        }

        if (mobile_number !== undefined) {
            userFields.push("mobile_number = ?");
            userValues.push(String(mobile_number));
        }

        const updateUser = (callback) => {

            if (userFields.length === 0) {
                return callback(null);
            }

            const userSql = `
                UPDATE USER
                SET ${userFields.join(", ")}
                WHERE user_id = ?
            `;

            userValues.push(userId);

            db.query(userSql, userValues, callback);
        };

        // Update OWNER_PROFILE table
        updateUser((err) => {

            if (err) {
                return res.status(500).json({
                    message: "Error updating user details",
                    error: err.message
                });
            }

            if (address === undefined) {
                return res.status(200).json({
                    message: "Owner profile updated successfully"
                });
            }

            const profileSql = `
                UPDATE OWNER_PROFILE
                SET address = ?
                WHERE owner_id = ?
            `;

            db.query(
                profileSql,
                [address.trim(), ownerId],
                (err) => {

                    if (err) {
                        return res.status(500).json({
                            message: "Error updating owner address",
                            error: err.message
                        });
                    }

                    res.status(200).json({
                        message: "Owner profile updated successfully",
                        owner_id: ownerId
                    });
                }
            );
        });
    });
};


// GET Owner Properties
const getOwnerProperties = (req, res) => {

    const ownerId = Number(req.params.ownerId);

    // Validate owner ID
    if (!Number.isInteger(ownerId) || ownerId <= 0) {
        return res.status(400).json({
            message: "Invalid owner ID"
        });
    }

    // Check whether owner exists
    const checkSql = `
        SELECT owner_id
        FROM OWNER_PROFILE
        WHERE owner_id = ?
    `;

    db.query(checkSql, [ownerId], (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error checking owner",
                error: err.message
            });
        }

        if (result.length === 0) {
            return res.status(404).json({
                message: "Owner not found"
            });
        }

        // Fetch properties belonging to owner
        const propertySql = `
            SELECT *
            FROM PROPERTY
            WHERE owner_id = ?
            ORDER BY created_at DESC
        `;

        db.query(propertySql, [ownerId], (err, properties) => {

            if (err) {
                return res.status(500).json({
                    message: "Error fetching owner properties",
                    error: err.message
                });
            }

            res.status(200).json({
                message: "Owner properties fetched successfully",
                owner_id: ownerId,
                total: properties.length,
                properties: properties
            });
        });
    });
};


// GET Owner Dashboard
const getOwnerDashboard = (req, res) => {

    const ownerId = Number(req.params.ownerId);

    // Validate owner ID
    if (!Number.isInteger(ownerId) || ownerId <= 0) {
        return res.status(400).json({
            message: "Invalid owner ID"
        });
    }

    // Check whether owner exists
    const checkSql = `
        SELECT owner_id
        FROM OWNER_PROFILE
        WHERE owner_id = ?
    `;

    db.query(checkSql, [ownerId], (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Error checking owner",
                error: err.message
            });
        }

        if (result.length === 0) {
            return res.status(404).json({
                message: "Owner not found"
            });
        }

        // Fetch dashboard statistics
        const dashboardSql = `
            SELECT
                COUNT(*) AS total_properties,

                COALESCE(SUM(
                    CASE
                        WHEN availability_status = 'AVAILABLE'
                        THEN 1 ELSE 0
                    END
                ), 0) AS available_properties,

                COALESCE(SUM(
                    CASE
                        WHEN availability_status = 'BOOKED'
                        THEN 1 ELSE 0
                    END
                ), 0) AS booked_properties,

                COALESCE(SUM(
                    CASE
                        WHEN verification_status = 'PENDING'
                        THEN 1 ELSE 0
                    END
                ), 0) AS pending_verification,

                COALESCE(SUM(
                    CASE
                        WHEN verification_status = 'APPROVED'
                        THEN 1 ELSE 0
                    END
                ), 0) AS approved_properties,

                COALESCE(SUM(
                    CASE
                        WHEN verification_status = 'REJECTED'
                        THEN 1 ELSE 0
                    END
                ), 0) AS rejected_properties

            FROM PROPERTY
            WHERE owner_id = ?
        `;

        db.query(dashboardSql, [ownerId], (err, dashboardResult) => {

            if (err) {
                return res.status(500).json({
                    message: "Error fetching owner dashboard",
                    error: err.message
                });
            }

            res.status(200).json({
                message: "Owner dashboard fetched successfully",
                owner_id: ownerId,
                dashboard: dashboardResult[0]
            });
        });
    });
};


module.exports = {
    getOwnerProfile,
    updateOwnerProfile,
    getOwnerProperties,
    getOwnerDashboard
};