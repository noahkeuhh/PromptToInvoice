import express from "express";
import multer from "multer";
import path from "path";
import fs from "fs";

import { requireAuth } from "../middleware/requireAuth.js";
import {
  createBusinessProfile,
  getMyBusinessProfile,
  updateBusinessProfile,
} from "../controllers/businessProfileController.js";

const businessProfileRouter = express.Router();

businessProfileRouter.use(requireAuth);

const UPLOAD_DIR = path.join(process.cwd(), "uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// multer setup
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const unique = Date.now() + "-" + Math.round(Math.random() * 1e9);
    const ext = path.extname(file.originalname || "").toLowerCase();
    cb(null, `business-${unique}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files (PNG, JPG, WEBP, SVG) are allowed."));
    }
  },
});

const uploadFields = upload.fields([
  { name: "logo", maxCount: 1 },
  { name: "stamp", maxCount: 1 },
  { name: "signature", maxCount: 1 },
  { name: "logoName", maxCount: 1 },
  { name: "stampName", maxCount: 1 },
  { name: "signatureNameMeta", maxCount: 1 },
]);

function handleUpload(req, res, next) {
  uploadFields(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const msg =
        err.code === "LIMIT_FILE_SIZE"
          ? "Uploaded file is too large (max 5MB)."
          : `Upload error: ${err.message}`;
      return res.status(400).json({ success: false, message: msg });
    }
    return res.status(400).json({
      success: false,
      message: err?.message || "Invalid file upload.",
    });
  });
}

// create
businessProfileRouter.post("/", handleUpload, createBusinessProfile);

// to update
businessProfileRouter.put("/:id", handleUpload, updateBusinessProfile);

businessProfileRouter.get("/me", getMyBusinessProfile);

export default businessProfileRouter;