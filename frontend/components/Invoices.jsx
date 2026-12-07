"use client";

import React, { useMemo, useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import StatusBadge from "@/components/StatusBadge";
import AiInvoiceModal from "@/components/AiInvoiceModal";
import GeminiIcon from "@/components/GeminiIcon";
import { invoicesStyles } from "@/assets/dummyStyles";
import { useAuth } from "@/context/AuthContext";
import { setNavState } from "@/lib/navState";

const API_BASE = "http://localhost:4000";

/* ---------- helpers ---------- */
/* ----------------- frontend-only: normalize image URLs ----------------- */
function resolveImageUrl(url) {
    if (!url) return null;
    const s = String(url).trim();
    if (!s || s === "null" || s === "undefined") return null;

    // keep data/blobs as-is
    if (s.startsWith("data:") || s.startsWith("blob:")) return s;

    // absolute http(s)
    if (/^https?:\/\//i.test(s)) {
        try {
            const parsed = new URL(s);
            if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
                // rewrite localhost -> API_BASE
                const path =
                    parsed.pathname + (parsed.search || "") + (parsed.hash || "");
                return `${API_BASE.replace(/\/+$/, "")}${path}`;
            }
            return parsed.href;
        } catch (e) {
            // fall through to relative handling
        }
    }

    // relative paths like "/uploads/..." or "uploads/..." -> prefix with API_BASE
    return `${API_BASE.replace(/\/+$/, "")}/${s.replace(/^\/+/, "")}`;
}

function normalizeInvoiceFromServer(inv = {}) {
    const routeId = inv._id ? String(inv._id) : inv.id || inv.invoiceNumber || "";
    const displayNumber = inv.invoiceNumber || inv.id || routeId;
    const amount =
        inv.total ??
        inv.amount ??
        (inv.subtotal !== undefined ? inv.subtotal + (inv.tax ?? 0) : 0);
    const status = inv.status ?? inv.statusLabel ?? "Draft";

    // Resolve any image/url fields so frontend doesn't try to load localhost from deployed client
    const logo = resolveImageUrl(
        inv.logoDataUrl ?? inv.logoUrl ?? inv.logo ?? null
    );
    const stamp = resolveImageUrl(
        inv.stampDataUrl ?? inv.stampUrl ?? inv.stamp ?? null
    );
    const signature = resolveImageUrl(
        inv.signatureDataUrl ?? inv.signatureUrl ?? inv.signature ?? null
    );

    return {
        ...inv,
        id: routeId,
        invoiceNumber: displayNumber,
        amount,
        status,
        // normalized image fields (safe for deployed frontend)
        logo,
        stamp,
        signature,
    };
}

function normalizeClient(raw) {
    if (!raw) return { name: "", email: "", address: "", phone: "" };
    if (typeof raw === "string")
        return { name: raw, email: "", address: "", phone: "" };
    if (typeof raw === "object") {
        return {
            name: raw.name ?? raw.company ?? raw.client ?? "",
            email: raw.email ?? raw.emailAddress ?? "",
            address: raw.address ?? "",
            phone: raw.phone ?? raw.contact ?? "",
        };
    }
    return { name: "", email: "", address: "", phone: "" };
}

function formatCurrency(amount = 0, currency = "USD") {
    try {
        if (currency === "USD") {
            return new Intl.NumberFormat("en-US", {
                style: "currency",
                currency: "USD",
            }).format(amount);
        }
        if (currency === "EUR") {
            return new Intl.NumberFormat("en-US", {
                style: "currency",
                currency: "EUR",
            }).format(amount);
        }
        return new Intl.NumberFormat("en-US", {
            style: "currency",
            currency,
        }).format(amount);
    } catch {
        return `${currency} ${amount}`;
    }
}

/* ---------- date formatting helper: MM/DD/YYYY (e.g. 12/07/2025) ---------- */
function formatDate(dateInput) {
    if (!dateInput) return "—";
    const d = dateInput instanceof Date ? dateInput : new Date(String(dateInput));
    if (Number.isNaN(d.getTime())) return "—";
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${mm}/${dd}/${yyyy}`;
}

/* icons (same as you had) */
const SearchIcon = ({ className = "w-4 h-4" }) => (
    <svg
        className={className}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
    >
        <path d="M21 21l-4.35-4.35M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z" />
    </svg>
);
const SortIcon = ({ className = "w-4 h-4", direction = "asc" }) => (
    <svg
        className={`${className} ${direction === "desc" ? "rotate-180" : ""}`}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
    >
        <path d="M7 15l5 5 5-5M7 9l5-5 5 5" />
    </svg>
);
const FilterIcon = ({ className = "w-4 h-4" }) => (
    <svg
        className={className}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
    >
        <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" />
    </svg>
);
const PlusIcon = ({ className = "w-4 h-4" }) => (
    <svg
        className={className}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
    >
        <path d="M12 5v14m-7-7h14" />
    </svg>
);
const EyeIcon = ({ className = "w-4 h-4" }) => (
    <svg
        className={className}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
    >
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
    </svg>
);
const ResetIcon = ({ className = "w-4 h-4" }) => (
    <svg
        className={className}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
    >
        <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <path d="M3 3v5h5" />
    </svg>
);

/* Pagination component */
function Pagination({ page, totalPages, onChange }) {
    if (totalPages <= 1) return null;
    const pages = [];
    const start = Math.max(1, page - 2);
    const end = Math.min(totalPages, start + 4);
    for (let i = start; i <= end; i++) pages.push(i);
    return (
        <div className={invoicesStyles.pagination}>
            <div className={invoicesStyles.paginationText}>
                Page {page} of {totalPages}
            </div>
            <div className={invoicesStyles.paginationControls}>
                <button
                    type="button"
                    onClick={() => onChange(Math.max(1, page - 1))}
                    disabled={page === 1}
                    className={invoicesStyles.paginationButton}
                >
                    Previous
                </button>
                <div className={invoicesStyles.paginationNumbers}>
                    {pages.map((p) => (
                        <button
                            key={p}
                            type="button"
                            onClick={() => onChange(p)}
                            className={`${invoicesStyles.paginationNumber} ${p === page
                                    ? invoicesStyles.paginationNumberActive
                                    : invoicesStyles.paginationNumberInactive
                                }`}
                        >
                            {p}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={() => onChange(Math.min(totalPages, page + 1))}
                    disabled={page === totalPages}
                    className={invoicesStyles.paginationButton}
                >
                    Next
                </button>
            </div>
        </div>
    );
}

/* ---------- Component ---------- */
export default function InvoicesPage() {
    const router = useRouter();
    const { getToken, isSignedIn } = useAuth();

    // helper to obtain token (with a forceRefresh retry)
    const obtainToken = useCallback(async () => {
        if (typeof getToken !== "function") return null;
        try {
            let token = await getToken({ template: "default" }).catch(() => null);
            if (!token) {
                token = await getToken({ forceRefresh: true }).catch(() => null);
            }
            return token;
        } catch {
            return null;
        }
    }, [getToken]);

    const [allInvoices, setAllInvoices] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    // filters
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState("all");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const [perPage, setPerPage] = useState(6);

    // sorting/pagination
    const [sortBy, setSortBy] = useState({ key: "issueDate", dir: "desc" });
    const [page, setPage] = useState(1);

    // AI modal
    const [aiOpen, setAiOpen] = useState(false);
    const [aiLoading, setAiLoading] = useState(false);

    // fetch invoices from backend (auth-aware)
    const fetchInvoices = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const token = await obtainToken();
            const headers = { Accept: "application/json" };
            if (token) headers["Authorization"] = `Bearer ${token}`;

            const res = await fetch(`${API_BASE}/api/invoices`, {
                method: "GET",
                headers,
            });
            if (res.status === 401) {
                setError("Unauthorized. Please sign in.");
                setAllInvoices([]);
                setLoading(false);
                return;
            }
            if (!res.ok) {
                const json = await res.json().catch(() => null);
                throw new Error(json?.message || `Failed to fetch (${res.status})`);
            }
            const json = await res.json().catch(() => null);
            const raw = Array.isArray(json?.data) ? json.data : json || [];
            const mapped = raw.map(normalizeInvoiceFromServer);
            setAllInvoices(mapped);
        } catch (err) {
            console.error("fetchInvoices error:", err);
            setError(err?.message || "Failed to load invoices");
            // keep existing list if any
        } finally {
            setLoading(false);
        }
    }, [obtainToken]);

    useEffect(() => {
        // load invoices on mount and whenever auth state changes
        fetchInvoices();
    }, [fetchInvoices, isSignedIn]);

    // client-side filtering/sorting (same logic)
    const filtered = useMemo(() => {
        let arr = Array.isArray(allInvoices) ? allInvoices.slice() : [];

        if (search.trim()) {
            const q = search.toLowerCase();
            arr = arr.filter((i) => {
                const client = normalizeClient(i.client);
                return (
                    (client.name && client.name.toLowerCase().includes(q)) ||
                    (client.email && client.email.toLowerCase().includes(q)) ||
                    (i.invoiceNumber && i.invoiceNumber.toLowerCase().includes(q)) ||
                    (i.id && i.id.toLowerCase().includes(q)) ||
                    String(i.fromEmail || i.email || "")
                        .toLowerCase()
                        .includes(q) ||
                    String(i.fromBusinessName || i.company || "")
                        .toLowerCase()
                        .includes(q)
                );
            });
        }

        if (status !== "all")
            arr = arr.filter(
                (i) =>
                    (i.status || "").toString().toLowerCase() ===
                    status.toString().toLowerCase()
            );

        if (from || to) {
            arr = arr.filter((i) => {
                const d = new Date(i.issueDate || i.date || i.createdAt).setHours(
                    0,
                    0,
                    0,
                    0
                );
                if (from) {
                    const f = new Date(from).setHours(0, 0, 0, 0);
                    if (d < f) return false;
                }
                if (to) {
                    const t = new Date(to).setHours(23, 59, 59, 999);
                    if (d > t) return false;
                }
                return true;
            });
        }

        arr.sort((a, b) => {
            const ak = a[sortBy.key];
            const bk = b[sortBy.key];

            if (typeof ak === "number" && typeof bk === "number")
                return sortBy.dir === "asc" ? ak - bk : bk - ak;

            const ad = Date.parse(ak || a.issueDate || a.dueDate || "");
            const bd = Date.parse(bk || b.issueDate || b.dueDate || "");
            if (!isNaN(ad) && !isNaN(bd))
                return sortBy.dir === "asc" ? ad - bd : bd - ad;

            const as = (ak || "").toString().toLowerCase();
            const bs = (bk || "").toString().toLowerCase();
            if (as < bs) return sortBy.dir === "asc" ? -1 : 1;
            if (as > bs) return sortBy.dir === "asc" ? 1 : -1;
            return 0;
        });

        return arr;
    }, [allInvoices, search, status, from, to, sortBy]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    const startIndex = (page - 1) * perPage;
    const pageData = filtered.slice(startIndex, startIndex + perPage);

    useEffect(() => {
        if (page > totalPages) setPage(1);
    }, [totalPages]);

    function handleSort(key) {
        setSortBy((s) =>
            s.key === key
                ? { key, dir: s.dir === "asc" ? "desc" : "asc" }
                : { key, dir: "asc" }
        );
    }

    function openInvoice(inv) {
        const found = allInvoices.find((x) => x && x.id === inv.id) || inv;
        setNavState(inv.id, found);
        router.push(`/app/invoices/${inv.id}/preview`);
    }

    // delete invoice (backend)
    async function handleDeleteInvoice(inv) {
        if (!inv?.id) return;
        const label = inv.invoiceNumber || inv.id;
        if (!confirm(`Delete invoice ${label}? This cannot be undone.`)) return;
        try {
            const token = await obtainToken();
            if (!token) {
                alert("Delete requires authentication. Please sign in.");
                router.push("/login");
                return;
            }
            const res = await fetch(
                `${API_BASE}/api/invoices/${encodeURIComponent(inv.id)}`,
                {
                    method: "DELETE",
                    headers: { Authorization: `Bearer ${token}` },
                }
            );
            if (res.status === 401) {
                alert("Unauthorized. Please sign in.");
                router.push("/login");
                return;
            }
            if (!res.ok) {
                const json = await res.json().catch(() => null);
                throw new Error(json?.message || `Delete failed (${res.status})`);
            }
            await fetchInvoices();
            alert("Invoice deleted.");
        } catch (err) {
            console.error("deleteInvoice error:", err);
            alert(err?.message || "Failed to delete invoice.");
        }
    }

    // AI flow: call AI -> enrich with business profile -> create invoice on backend (requires auth).
    // NOTE: Any failure throws a readable Error so AiInvoiceModal displays it to the user.
    async function handleGenerateFromAI(rawText) {
        setAiLoading(true);
        try {
            const token = await obtainToken();
            if (!token) {
                throw new Error(
                    "Please sign in to generate and save an invoice with AI."
                );
            }

            const aiRes = await fetch(`${API_BASE}/api/ai/generate`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ prompt: rawText }),
            });

            const bodyText = await aiRes.text().catch(() => null);
            let bodyJson = null;
            try {
                bodyJson = bodyText ? JSON.parse(bodyText) : null;
            } catch {
                bodyJson = null;
            }

            if (!aiRes.ok) {
                if (aiRes.status === 401) {
                    throw new Error(
                        (bodyJson && bodyJson.message) ||
                            "Your session expired. Please sign in again."
                    );
                }

                const serverMessage =
                    (bodyJson && (bodyJson.detail || bodyJson.message)) ||
                    bodyText ||
                    `AI generate failed (${aiRes.status})`;

                if (
                    aiRes.status === 429 ||
                    /quota|exhausted|resource_exhausted/i.test(serverMessage)
                ) {
                    throw new Error(`AI provider quota/exhausted: ${serverMessage}`);
                }

                throw new Error(serverMessage);
            }

            const aiInvoice = bodyJson?.data;
            if (!aiInvoice || typeof aiInvoice !== "object") {
                throw new Error("AI returned no invoice data (unexpected response).");
            }

            // Enrich with the user's business profile defaults when available
            let profile = null;
            try {
                const profileRes = await fetch(`${API_BASE}/api/businessProfile/me`, {
                    method: "GET",
                    headers: {
                        Authorization: `Bearer ${token}`,
                        Accept: "application/json",
                    },
                });
                if (profileRes.ok) {
                    const profileJson = await profileRes.json().catch(() => null);
                    profile = profileJson?.data || null;
                }
            } catch {
                profile = null;
            }

            const resolvedTaxPercent =
                aiInvoice.taxPercent !== null &&
                aiInvoice.taxPercent !== undefined &&
                Number.isFinite(Number(aiInvoice.taxPercent))
                    ? Number(aiInvoice.taxPercent)
                    : Number.isFinite(Number(profile?.defaultTaxPercent))
                        ? Number(profile.defaultTaxPercent)
                        : 0;

            const payload = {
                ...(aiInvoice.invoiceNumber && String(aiInvoice.invoiceNumber).trim()
                    ? { invoiceNumber: String(aiInvoice.invoiceNumber).trim() }
                    : {}),
                issueDate:
                    aiInvoice.issueDate || new Date().toISOString().slice(0, 10),
                dueDate: aiInvoice.dueDate || "",
                currency: aiInvoice.currency === "EUR" ? "EUR" : "USD",
                status: "draft",
                fromBusinessName:
                    aiInvoice.fromBusinessName || profile?.businessName || "",
                fromEmail: aiInvoice.fromEmail || profile?.email || "",
                fromAddress: aiInvoice.fromAddress || profile?.address || "",
                fromPhone: aiInvoice.fromPhone || profile?.phone || "",
                fromTaxId: aiInvoice.fromTaxId || profile?.taxId || "",
                client: aiInvoice.client || {},
                items: Array.isArray(aiInvoice.items) ? aiInvoice.items : [],
                taxPercent: resolvedTaxPercent,
                logoDataUrl: resolveImageUrl(profile?.logoUrl) || null,
                stampDataUrl: resolveImageUrl(profile?.stampUrl) || null,
                signatureDataUrl: resolveImageUrl(profile?.signatureUrl) || null,
                signatureName: profile?.signatureOwnerName || "",
                signatureTitle: profile?.signatureOwnerTitle || "",
                notes: aiInvoice.notes || "",
            };

            const createRes = await fetch(`${API_BASE}/api/invoices`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify(payload),
            });

            const createText = await createRes.text().catch(() => null);
            let createJson = null;
            try {
                createJson = createText ? JSON.parse(createText) : null;
            } catch {
                createJson = null;
            }

            if (!createRes.ok) {
                const errMsg =
                    (createJson && (createJson.message || createJson.detail)) ||
                    createText ||
                    `Failed to save AI invoice (${createRes.status})`;
                throw new Error(errMsg);
            }

            const savedRaw = createJson?.data || createJson;
            const saved = normalizeInvoiceFromServer(savedRaw);
            await fetchInvoices();
            setAiOpen(false);
            setNavState(saved.id, saved);
            router.push(`/app/invoices/${saved.id}/edit`);
        } finally {
            setAiLoading(false);
        }
    }

    // Helper: client initial
    const getClientInitial = (client) => {
        const c = normalizeClient(client);
        return c.name ? c.name.charAt(0).toUpperCase() : "C";
    };

    return (
        <div className={invoicesStyles.pageContainer}>
            {/* Header */}
            <div className={invoicesStyles.headerContainer}>
                <div>
                    <h1 className={invoicesStyles.headerTitle}>Invoice Management</h1>
                    <p className={invoicesStyles.headerSubtitle}>
                        Search, filter, and manage your invoices with powerful AI tools
                    </p>
                </div>

                <div className={invoicesStyles.headerActions}>
                    <button
                        type="button"
                        onClick={() => setAiOpen(true)}
                        className={invoicesStyles.aiButton}
                    >
                        <GeminiIcon className="w-6 h-6 group-hover:scale-110 transition-transform flex-none" />
                        Create with AI
                    </button>

                    <button
                        type="button"
                        onClick={() => router.push("/app/create-invoice")}
                        className={invoicesStyles.createButton}
                    >
                        <PlusIcon className="w-4 h-4" />
                        Create Invoice
                    </button>
                </div>
            </div>

            {/* Error banner */}
            {error && (
                <div
                    style={{
                        padding: 12,
                        background: "#fff4f4",
                        color: "#7f1d1d",
                        borderRadius: 6,
                        marginBottom: 12,
                    }}
                >
                    <div
                        style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                        }}
                    >
                        <div>{error}</div>
                        <div style={{ display: "flex", gap: 8 }}>
                            <button
                                type="button"
                                onClick={() => fetchInvoices()}
                                style={{
                                    padding: "6px 10px",
                                    background: "#efefef",
                                    borderRadius: 4,
                                }}
                            >
                                Retry
                            </button>
                            {String(error).toLowerCase().includes("unauthorized") && (
                                <button
                                    type="button"
                                    onClick={() => router.push("/login")}
                                    style={{
                                        padding: "6px 10px",
                                        background: "#111827",
                                        color: "white",
                                        borderRadius: 4,
                                    }}
                                >
                                    Sign in
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Stats */}
            <div className={invoicesStyles.statsGrid}>
                <div className={invoicesStyles.statCard}>
                    <div className={invoicesStyles.statValue}>{allInvoices.length}</div>
                    <div className={invoicesStyles.statLabel}>Total Invoices</div>
                </div>
                <div className={invoicesStyles.statCard}>
                    <div className={invoicesStyles.statValue}>
                        {
                            allInvoices.filter(
                                (inv) => (inv.status || "").toString().toLowerCase() === "paid"
                            ).length
                        }
                    </div>
                    <div className={invoicesStyles.statLabel}>Paid</div>
                </div>
                <div className={invoicesStyles.statCard}>
                    <div className={invoicesStyles.statValue}>
                        {
                            allInvoices.filter((inv) =>
                                ["unpaid", "overdue"].includes(
                                    (inv.status || "").toString().toLowerCase()
                                )
                            ).length
                        }
                    </div>
                    <div className={invoicesStyles.statLabel}>Unpaid</div>
                </div>
                <div className={invoicesStyles.statCard}>
                    <div className={invoicesStyles.statValue}>
                        {
                            allInvoices.filter(
                                (inv) => (inv.status || "").toString().toLowerCase() === "draft"
                            ).length
                        }
                    </div>
                    <div className={invoicesStyles.statLabel}>Drafts</div>
                </div>
            </div>

            {/* Filters */}
            <div className={invoicesStyles.filtersCard}>
                <div className={invoicesStyles.filtersHeader}>
                    <div className={invoicesStyles.filtersHeaderLeft}>
                        <div className={invoicesStyles.filtersIconContainer}>
                            <FilterIcon className="w-5 h-5" />
                        </div>
                        <h2 className={invoicesStyles.filtersTitle}>Filters & Search</h2>
                    </div>
                    <div className={invoicesStyles.filtersCount}>
                        Showing{" "}
                        <span className={invoicesStyles.filtersCountNumber}>
                            {filtered.length}
                        </span>{" "}
                        of {allInvoices.length} invoices
                    </div>
                </div>

                <div className={invoicesStyles.filtersGrid}>
                    <div className={invoicesStyles.searchContainer}>
                        <label
                            htmlFor="invoice-search"
                            className={invoicesStyles.filterLabel}
                        >
                            Search Invoices
                        </label>
                        <div className={invoicesStyles.searchInputContainer}>
                            <div className={invoicesStyles.searchIcon}>
                                <SearchIcon className="w-5 h-5 text-gray-400" />
                            </div>
                            <input
                                id="invoice-search"
                                name="search"
                                value={search}
                                onChange={(e) => {
                                    setSearch(e.target.value);
                                    setPage(1);
                                }}
                                onKeyDown={(e) => e.key === "Enter" && setPage(1)}
                                placeholder="Search by client, invoice ID, email..."
                                className={invoicesStyles.searchInput}
                            />
                        </div>
                    </div>

                    <div>
                        <label
                            htmlFor="status-filter"
                            className={invoicesStyles.filterLabel}
                        >
                            Status
                        </label>
                        <select
                            id="status-filter"
                            value={status}
                            onChange={(e) => {
                                setStatus(e.target.value);
                                setPage(1);
                            }}
                            className={invoicesStyles.selectInput}
                        >
                            <option value="all">All Status</option>
                            <option value="Paid">Paid</option>
                            <option value="Unpaid">Unpaid</option>
                            <option value="Overdue">Overdue</option>
                            <option value="Draft">Draft</option>
                        </select>
                    </div>

                    <div className={invoicesStyles.dateRangeContainer}>
                        <label className={invoicesStyles.filterLabel}>Date Range</label>
                        <div className={invoicesStyles.dateRangeFlex}>
                            <input
                                id="from-date"
                                name="from"
                                type="date"
                                value={from}
                                onChange={(e) => {
                                    setFrom(e.target.value);
                                    setPage(1);
                                }}
                                className={invoicesStyles.dateInput}
                                aria-label="Start date"
                            />
                            <div className={invoicesStyles.dateSeparator}>
                                <span className={invoicesStyles.dateSeparatorText}>to</span>
                            </div>
                            <input
                                id="to-date"
                                name="to"
                                type="date"
                                value={to}
                                onChange={(e) => {
                                    setTo(e.target.value);
                                    setPage(1);
                                }}
                                className={invoicesStyles.dateInput}
                                aria-label="End date"
                            />
                        </div>
                    </div>
                </div>

                <div className={invoicesStyles.filtersFooter}>
                    <div className={invoicesStyles.perPageContainer}>
                        <label htmlFor="per-page" className={invoicesStyles.perPageLabel}>
                            Show
                        </label>
                        <select
                            id="per-page"
                            value={perPage}
                            onChange={(e) => {
                                setPerPage(Number(e.target.value));
                                setPage(1);
                            }}
                            className={invoicesStyles.perPageSelect}
                        >
                            <option value={6}>6 per page</option>
                            <option value={10}>10 per page</option>
                            <option value={20}>20 per page</option>
                        </select>
                    </div>

                    <div style={{ display: "flex", gap: 8 }}>
                        <button
                            type="button"
                            onClick={() => {
                                setSearch("");
                                setStatus("all");
                                setFrom("");
                                setTo("");
                                setPage(1);
                            }}
                            className={invoicesStyles.resetButton}
                        >
                            <ResetIcon className="w-4 h-4" /> Reset Filters
                        </button>
                        <button
                            type="button"
                            onClick={() => fetchInvoices()}
                            className={invoicesStyles.resetButton}
                        >
                            Refresh
                        </button>
                    </div>
                </div>
            </div>

            {/* Table */}
            <div className={invoicesStyles.tableCard}>
                <div className={invoicesStyles.tableHeader}>
                    <div className={invoicesStyles.tableHeaderContent}>
                        <div>
                            <h3 className={invoicesStyles.tableTitle}>All Invoices</h3>
                            <p className={invoicesStyles.tableSubtitle}>
                                Sorted by{" "}
                                <span className={invoicesStyles.tableSubtitleBold}>
                                    {sortBy.key}
                                </span>{" "}
                                ·{" "}
                                <span className={invoicesStyles.tableSubtitleBold}>
                                    {sortBy.dir === "asc" ? "Ascending" : "Descending"}
                                </span>
                            </p>
                        </div>
                    </div>
                </div>

                <div className={invoicesStyles.tableContainer}>
                    <table className={invoicesStyles.table}>
                        <thead>
                            <tr className={invoicesStyles.tableHead}>
                                <th
                                    onClick={() => handleSort("client")}
                                    className={invoicesStyles.tableHeaderCell}
                                >
                                    <div className={invoicesStyles.tableHeaderContent}>
                                        Client{" "}
                                        <SortIcon
                                            direction={sortBy.key === "client" ? sortBy.dir : "asc"}
                                        />
                                    </div>
                                </th>
                                <th
                                    onClick={() => handleSort("amount")}
                                    className={invoicesStyles.tableHeaderCell}
                                >
                                    <div className={invoicesStyles.tableHeaderContent}>
                                        Amount{" "}
                                        <SortIcon
                                            direction={sortBy.key === "amount" ? sortBy.dir : "asc"}
                                        />
                                    </div>
                                </th>
                                <th
                                    onClick={() => handleSort("status")}
                                    className={invoicesStyles.tableHeaderCell}
                                >
                                    <div className={invoicesStyles.tableHeaderContent}>
                                        Status{" "}
                                        <SortIcon
                                            direction={sortBy.key === "status" ? sortBy.dir : "asc"}
                                        />
                                    </div>
                                </th>
                                <th
                                    onClick={() => handleSort("dueDate")}
                                    className={invoicesStyles.tableHeaderCell}
                                >
                                    <div className={invoicesStyles.tableHeaderContent}>
                                        Due Date{" "}
                                        <SortIcon
                                            direction={sortBy.key === "dueDate" ? sortBy.dir : "asc"}
                                        />
                                    </div>
                                </th>
                                <th className={invoicesStyles.tableHeaderCellRight}>Actions</th>
                            </tr>
                        </thead>
                        <tbody className={invoicesStyles.tableBody}>
                            {pageData.map((inv) => {
                                const client = normalizeClient(inv.client);
                                const clientInitial = getClientInitial(inv.client);
                                return (
                                    <tr key={inv.id} className={invoicesStyles.tableRow}>
                                        <td className={invoicesStyles.clientCell}>
                                            <div className={invoicesStyles.clientContainer}>
                                                <div className={invoicesStyles.clientAvatar}>
                                                    {clientInitial}
                                                </div>
                                                <div>
                                                    <div className={invoicesStyles.clientInfo}>
                                                        {client.name || inv.fromBusinessName || inv.invoiceNumber || inv.id}
                                                    </div>
                                                    <div className={invoicesStyles.clientId}>
                                                        {inv.invoiceNumber || inv.id}
                                                    </div>
                                                    <div className={invoicesStyles.clientEmail}>
                                                        {client.email || inv.email}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className={invoicesStyles.amountCell}>
                                            {formatCurrency(inv.amount || 0, inv.currency)}
                                        </td>
                                        <td className={invoicesStyles.statusCell}>
                                            <StatusBadge
                                                status={inv.status}
                                                size="default"
                                                showIcon
                                            />
                                        </td>
                                        <td className={invoicesStyles.dateCell}>
                                            {inv.dueDate ? formatDate(inv.dueDate) : "—"}
                                        </td>
                                        <td className={invoicesStyles.actionsCell}>
                                            <div className={invoicesStyles.actionsContainer}>
                                                <button
                                                    type="button"
                                                    onClick={() => openInvoice(inv)}
                                                    className={invoicesStyles.viewButton}
                                                >
                                                    <EyeIcon className={invoicesStyles.buttonIcon} /> View
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteInvoice(inv)}
                                                    className={invoicesStyles.sendButton}
                                                    title="Delete invoice"
                                                    style={{
                                                        background: "#ffefef",
                                                        color: "#b91c1c",
                                                        borderColor: "#fca5a5",
                                                    }}
                                                >
                                                    Delete
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                            {pageData.length === 0 && !loading && (
                                <tr>
                                    <td colSpan="5" className={invoicesStyles.emptyState}>
                                        <div className={invoicesStyles.emptyStateText}>
                                            <div className={invoicesStyles.emptyStateIconContainer}>
                                                <SearchIcon className={invoicesStyles.emptyStateIcon} />
                                            </div>
                                            <div className={invoicesStyles.emptyStateTitle}>
                                                No invoices found
                                            </div>
                                            <p className={invoicesStyles.emptyStateMessage}>
                                                Try adjusting your search filters or create a new
                                                invoice to get started.
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() => router.push("/app/create-invoice")}
                                                className={invoicesStyles.emptyStateAction}
                                            >
                                                Create your first invoice
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            )}
                            {loading && (
                                <tr>
                                    <td colSpan="5" style={{ padding: 40, textAlign: "center" }}>
                                        Loading invoices...
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                {pageData.length > 0 && (
                    <div className={invoicesStyles.paginationContainer}>
                        <Pagination
                            page={page}
                            totalPages={totalPages}
                            onChange={(p) => setPage(p)}
                        />
                    </div>
                )}
            </div>

            {/* AI modal */}
            <AiInvoiceModal
                open={aiOpen}
                onClose={() => setAiOpen(false)}
                onGenerate={handleGenerateFromAI}
                initialText=""
            />
        </div>
    );
}
