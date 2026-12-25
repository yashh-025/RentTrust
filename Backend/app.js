const express = require("express");
const ownerRoutes = require("./routes/ownerRoutes");

const app = express();

app.use(express.json({ limit: "1mb" }));
app.use("/api/owners", ownerRoutes);

app.use((req, res) => {
    res.status(404).json({
        message: "Route not found"
    });
});

module.exports = app;
