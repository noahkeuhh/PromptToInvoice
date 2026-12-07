import BusinessProfile from "../models/businessProfileModel.js";

function getBaseUrl(req) {
  const host = req.get("host");
  if (host) return `${req.protocol || "http"}://${host}`;
  return "http://localhost:4000";
}

function sanitizeImageValue(val) {
  if (val === undefined) return undefined;
  if (val === null) return null;
  const s = String(val).trim();
  if (!s || s === "null" || s === "undefined" || s.startsWith("blob:")) {
    return null;
  }
  return s;
}

// file to url
function uploadedFilesToUrls(req) {
  const urls = {};
  if (!req.files) return urls;
  const base = getBaseUrl(req);

  const logoArr = req.files.logo || req.files.logoName || [];
  const stampArr = req.files.stamp || req.files.stampName || [];
  const sigArr = req.files.signature || req.files.signatureNameMeta || [];

  if (logoArr[0]) urls.logoUrl = `${base}/uploads/${logoArr[0].filename}`;
  if (stampArr[0]) urls.stampUrl = `${base}/uploads/${stampArr[0].filename}`;
  if (sigArr[0]) urls.signatureUrl = `${base}/uploads/${sigArr[0].filename}`;

  return urls;
}

function normalizeProfileResponse(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  obj.logoUrl = sanitizeImageValue(obj.logoUrl) ?? null;
  obj.stampUrl = sanitizeImageValue(obj.stampUrl) ?? null;
  obj.signatureUrl = sanitizeImageValue(obj.signatureUrl) ?? null;
  return obj;
}

function parseTaxPercent(val, fallback = 0) {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100, n));
}

// create a business profile (or update existing profile for this user)
export async function createBusinessProfile(req, res) {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const body = req.body || {};
    const fileUrls = uploadedFilesToUrls(req);

    const existing = await BusinessProfile.findOne({ owner: userId });
    if (existing) {
      req.params = { ...req.params, id: existing._id.toString() };
      return updateBusinessProfile(req, res);
    }

    const profile = new BusinessProfile({
      owner: userId,
      businessName: body.businessName || "ABC Solutions",
      email: body.email || "",
      address: body.address || "",
      phone: body.phone || "",
      taxId: body.taxId || body.gst || "", // Support legacy GST field
      logoUrl: fileUrls.logoUrl ?? sanitizeImageValue(body.logoUrl) ?? null,
      stampUrl: fileUrls.stampUrl ?? sanitizeImageValue(body.stampUrl) ?? null,
      signatureUrl:
        fileUrls.signatureUrl ?? sanitizeImageValue(body.signatureUrl) ?? null,
      signatureOwnerName: body.signatureOwnerName || "",
      signatureOwnerTitle: body.signatureOwnerTitle || "",
      defaultTaxPercent: parseTaxPercent(body.defaultTaxPercent, 0),
      notes: body.notes || "",
    });

    const saved = await profile.save();
    return res.status(201).json({
      success: true,
      data: normalizeProfileResponse(saved),
      message: "Business Profile Created",
    });
  } catch (err) {
    console.error("CreateBusiness Profile error:", err);
    return res.status(500).json({
      success: false,
      message: err?.message || "Server Error",
    });
  }
}

// to update business profile
export async function updateBusinessProfile(req, res) {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const { id } = req.params;
    const body = req.body || {};
    const fileUrls = uploadedFilesToUrls(req);

    const existing = await BusinessProfile.findById(id);
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Business profile not found",
      });
    }

    if (existing.owner.toString() !== userId) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Not your profile.",
      });
    }

    const update = {};
    if (body.businessName !== undefined) {
      update.businessName = body.businessName || existing.businessName || "ABC Solutions";
    }
    if (body.email !== undefined) update.email = body.email;
    if (body.address !== undefined) update.address = body.address;
    if (body.phone !== undefined) update.phone = body.phone;
    if (body.taxId !== undefined) update.taxId = body.taxId;
    else if (body.gst !== undefined) update.taxId = body.gst; // Support legacy GST field

    if (fileUrls.logoUrl) update.logoUrl = fileUrls.logoUrl;
    else if (body.logoUrl !== undefined) update.logoUrl = sanitizeImageValue(body.logoUrl);

    if (fileUrls.stampUrl) update.stampUrl = fileUrls.stampUrl;
    else if (body.stampUrl !== undefined) update.stampUrl = sanitizeImageValue(body.stampUrl);

    if (fileUrls.signatureUrl) update.signatureUrl = fileUrls.signatureUrl;
    else if (body.signatureUrl !== undefined) update.signatureUrl = sanitizeImageValue(body.signatureUrl);

    if (body.signatureOwnerName !== undefined) update.signatureOwnerName = body.signatureOwnerName;
    if (body.signatureOwnerTitle !== undefined) update.signatureOwnerTitle = body.signatureOwnerTitle;
    if (body.defaultTaxPercent !== undefined) {
      update.defaultTaxPercent = parseTaxPercent(body.defaultTaxPercent, existing.defaultTaxPercent ?? 0);
    }
    if (body.notes !== undefined) update.notes = body.notes;

    const updated = await BusinessProfile.findByIdAndUpdate(id, update, {
      new: true,
      runValidators: true,
    });

    return res.status(200).json({
      success: true,
      data: normalizeProfileResponse(updated),
      message: "Profile updated",
    });
  } catch (err) {
    console.error("UpdateBusiness Profile error:", err);
    return res.status(500).json({
      success: false,
      message: err?.message || "Server Error",
    });
  }
}

// to get mybusiness profile
export async function getMyBusinessProfile(req, res) {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const profile = await BusinessProfile.findOne({ owner: userId }).lean();
    if (!profile) {
      return res.status(200).json({
        success: true,
        data: null,
        message: "No profile found",
      });
    }

    return res.status(200).json({
      success: true,
      data: normalizeProfileResponse(profile),
    });
  } catch (err) {
    console.error("GetMyBusiness Profile error:", err);
    return res.status(500).json({
      success: false,
      message: "Server Error",
    });
  }
}