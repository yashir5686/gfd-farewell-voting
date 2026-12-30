"use client";

import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { Contestant } from "@/lib/types";
import { BrandButton } from "@/components/BrandButton";
import { ContestantImage } from "@/components/ContestantImage";

interface AdminContestantRow extends Contestant {
  voteCount: number;
}

interface AdminContestantsTabProps {
  onDataChanged: () => Promise<void>;
}

export function AdminContestantsTab({ onDataChanged }: AdminContestantsTabProps) {
  const [contestants, setContestants] = useState<AdminContestantRow[]>([]);
  const [hasEverStarted, setHasEverStarted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editing, setEditing] = useState<AdminContestantRow | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [bio, setBio] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [previewFailedFor, setPreviewFailedFor] = useState<string | null>(null);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const fetchContestants = async () => {
    try {
      const res = await fetch("/api/admin/contestants", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load contestants.");
      const data = (await res.json()) as {
        contestants: AdminContestantRow[];
        votingHasEverStarted: boolean;
      };
      setContestants(data.contestants);
      setHasEverStarted(data.votingHasEverStarted);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load contestants.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetch("/api/admin/contestants", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to load contestants.");
        return (await res.json()) as {
          contestants: AdminContestantRow[];
          votingHasEverStarted: boolean;
        };
      })
      .then((data) => {
        if (!active) return;
        setContestants(data.contestants);
        setHasEverStarted(data.votingHasEverStarted);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load contestants.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const openCreateForm = () => {
    setEditing(null);
    setName("");
    setSubtitle("");
    setBio("");
    setPhotoUrl("");
    setPreviewFailedFor(null);
    setIsActive(true);
    setError(null);
    setFormOpen(true);
  };

  const openEditForm = (row: AdminContestantRow) => {
    setEditing(row);
    setName(row.name);
    setSubtitle(row.subtitle || "");
    setBio(row.bio || "");
    setPhotoUrl(row.photo_url || "");
    setPreviewFailedFor(null);
    setIsActive(row.is_active);
    setError(null);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    const trimmedPhoto = photoUrl.trim();
    if (
      trimmedPhoto &&
      !/^https?:\/\//i.test(trimmedPhoto) &&
      !(trimmedPhoto.startsWith("/") && !trimmedPhoto.startsWith("//"))
    ) {
      setError("Photo URL must start with https://, http://, or /.");
      setSaving(false);
      return;
    }
    try {
      const payload = {
        name: name.trim(),
        subtitle: subtitle.trim() || null,
        bio: bio.trim() || null,
        photo_url: trimmedPhoto || null,
        photo_storage_path: null,
        is_active: isActive,
      };
      const res = await fetch(
        editing ? `/api/admin/contestants/${editing.id}` : "/api/admin/contestants",
        {
          method: editing ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Save failed.");
      setFormOpen(false);
      setNotice(editing ? "Contestant updated." : "Contestant added.");
      await fetchContestants();
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save contestant.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (row: AdminContestantRow) => {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/admin/contestants/${row.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_active: !row.is_active }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error || "Could not change status.");
      return;
    }
    setNotice(`${row.name} ${!row.is_active ? "activated" : "deactivated"}.`);
    await fetchContestants();
    await onDataChanged();
  };

  const handleDelete = async (row: AdminContestantRow) => {
    if (!window.confirm(`Delete contestant "${row.name}"? This cannot be undone.`)) return;
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/admin/contestants/${row.id}`, { method: "DELETE" });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error || "Cannot delete contestant.");
      return;
    }
    setNotice(`Deleted ${row.name}.`);
    await fetchContestants();
    await onDataChanged();
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= contestants.length) return;
    const next = [...contestants];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setContestants(next);
    const res = await fetch("/api/admin/contestants/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedIds: next.map((c) => c.id) }),
    });
    if (!res.ok) {
      setError("Could not save new order.");
      await fetchContestants();
      return;
    }
    await fetchContestants();
    await onDataChanged();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-[10px] uppercase tracking-[0.26em] text-gold font-medium">
            Runway Lineup
          </p>
          <h2 className="font-serif text-3xl text-ivory">Contestant Management</h2>
        </div>
        <BrandButton onClick={openCreateForm}>Add Contestant</BrandButton>
      </div>

      {hasEverStarted && (
        <div className="rounded-2xl bg-amber-warn/[0.08] ring-1 ring-amber-warn/30 px-4 py-3 text-xs text-amber-warn/95">
          Voting has already started in this session. Deleting contestants is locked to protect
          historical vote records — use <strong>Deactivate</strong> to hide a contestant instead.
        </div>
      )}

      {error && (
        <div className="rounded-2xl bg-rose-alert/10 ring-1 ring-rose-alert/35 px-4 py-3 text-xs text-rose-alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl bg-emerald-live/10 ring-1 ring-emerald-live/30 px-4 py-3 text-xs text-emerald-live">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="py-16 flex items-center justify-center text-stone gap-2 text-xs uppercase tracking-[0.2em]">
          <Loader2 className="h-4 w-4 animate-spin text-gold" /> Loading contestants...
        </div>
      ) : contestants.length === 0 ? (
        <div className="gfd-bezel">
          <div className="gfd-bezel-inner p-12 text-center space-y-4">
            <p className="font-serif text-2xl text-ivory">No Contestants Added Yet</p>
            <p className="text-xs text-stone max-w-sm mx-auto">
              Add your real fashion show contestants with their runway portraits before starting
              the 5-minute voting window.
            </p>
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-2 rounded-full bg-gold/15 ring-1 ring-gold/40 px-5 py-2.5 text-xs uppercase tracking-[0.18em] text-gold-light hover:bg-gold/25 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Add First Contestant
            </button>
          </div>
        </div>
      ) : (
        <div className="gfd-bezel">
          <div className="gfd-bezel-inner divide-y divide-white/[0.06]">
            {contestants.map((c, idx) => (
              <div
                key={c.id}
                className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 sm:p-5"
              >
                <div className="flex items-center gap-4 flex-1 min-w-0">
                  <span className="font-serif text-xl text-gold/75 w-7 text-center tabular-nums shrink-0">
                    {idx + 1}
                  </span>
                  <div className="h-16 w-12 rounded-xl overflow-hidden bg-velvet shrink-0 ring-1 ring-white/10">
                    <ContestantImage
                      src={c.photo_url}
                      alt={c.name}
                      fallbackSizeClass="text-xl"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-serif text-xl text-ivory truncate">{c.name}</p>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[9px] uppercase tracking-[0.18em] ${
                          c.is_active
                            ? "bg-emerald-live/12 text-emerald-live ring-1 ring-emerald-live/30"
                            : "bg-white/[0.05] text-stone ring-1 ring-white/10"
                        }`}
                      >
                        {c.is_active ? "Active" : "Inactive"}
                      </span>
                    </div>
                    {c.subtitle && (
                      <p className="text-xs text-stone truncate mt-0.5">{c.subtitle}</p>
                    )}
                    <p className="text-[11px] text-stone-dim mt-1 tabular-nums">
                      Votes recorded: {c.voteCount}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleMove(idx, -1)}
                    disabled={idx === 0}
                    className="h-9 w-9 rounded-full bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 flex items-center justify-center text-ivory cursor-pointer"
                    title="Move up"
                    aria-label={`Move ${c.name} up`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMove(idx, 1)}
                    disabled={idx === contestants.length - 1}
                    className="h-9 w-9 rounded-full bg-white/[0.04] hover:bg-white/[0.1] disabled:opacity-30 flex items-center justify-center text-ivory cursor-pointer"
                    title="Move down"
                    aria-label={`Move ${c.name} down`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(c)}
                    className="h-9 w-9 rounded-full bg-white/[0.04] hover:bg-white/[0.1] flex items-center justify-center text-gold-light cursor-pointer"
                    title={c.is_active ? "Deactivate" : "Activate"}
                    aria-label={c.is_active ? `Deactivate ${c.name}` : `Activate ${c.name}`}
                  >
                    {c.is_active ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditForm(c)}
                    className="h-9 w-9 rounded-full bg-white/[0.04] hover:bg-white/[0.1] flex items-center justify-center text-ivory cursor-pointer"
                    title="Edit"
                    aria-label={`Edit ${c.name}`}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(c)}
                    disabled={hasEverStarted || c.voteCount > 0}
                    className="h-9 w-9 rounded-full bg-rose-alert/10 hover:bg-rose-alert/20 disabled:opacity-25 flex items-center justify-center text-rose-alert cursor-pointer"
                    title={
                      hasEverStarted || c.voteCount > 0
                        ? "Deletion locked after voting starts; deactivate instead"
                        : "Delete contestant"
                    }
                    aria-label={`Delete ${c.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="gfd-bezel-gold w-full max-w-lg max-h-[92dvh] overflow-y-auto">
            <form onSubmit={handleSave} className="gfd-bezel-inner p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-serif text-3xl text-ivory">
                  {editing ? "Edit Contestant" : "Add Contestant"}
                </h3>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="h-9 w-9 rounded-full bg-white/[0.05] text-stone hover:text-ivory flex items-center justify-center cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-start gap-4">
                <div className="h-24 w-18 rounded-xl overflow-hidden bg-velvet ring-1 ring-white/15 shrink-0">
                  {photoUrl.trim() && previewFailedFor !== photoUrl.trim() ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={photoUrl.trim()}
                      alt="Contestant preview"
                      referrerPolicy="no-referrer"
                      onError={() => setPreviewFailedFor(photoUrl.trim())}
                      className="h-full w-full object-cover object-top"
                    />
                  ) : (
                    <div className="h-full w-full flex items-center justify-center text-[10px] uppercase tracking-widest text-stone-dim px-1 text-center">
                      {photoUrl.trim() && previewFailedFor === photoUrl.trim()
                        ? "Failed"
                        : "Preview"}
                    </div>
                  )}
                </div>
                <div className="space-y-1.5 flex-1 min-w-0">
                  <label
                    htmlFor="contestant-photo-url"
                    className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-stone"
                  >
                    <Link2 className="h-3.5 w-3.5 text-gold" />
                    Image Web URL (optional)
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="contestant-photo-url"
                      type="url"
                      value={photoUrl}
                      onChange={(e) => {
                        setPhotoUrl(e.target.value);
                        setPreviewFailedFor(null);
                      }}
                      placeholder="https://example.com/contestant.jpg"
                      className="w-full rounded-xl bg-velvet px-3.5 py-2.5 text-xs font-mono text-ivory ring-1 ring-white/10 focus:ring-gold/55 focus:outline-none"
                    />
                    {photoUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoUrl("");
                          setPreviewFailedFor(null);
                        }}
                        className="rounded-xl bg-white/[0.05] px-3 text-[10px] uppercase tracking-[0.14em] text-stone hover:text-ivory cursor-pointer shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-stone-dim leading-snug">
                    {photoUrl.trim() && previewFailedFor === photoUrl.trim() ? (
                      <span className="text-rose-alert">
                        Could not preview this URL. Use a direct public image link (.jpg, .png, .webp).
                      </span>
                    ) : (
                      "Paste a direct public image link (e.g., Imgur, Postimages, Cloudinary, or HTTPS web URL). Stored in Firestore — no Blaze plan needed."
                    )}
                  </p>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-[0.2em] text-stone">
                  Contestant Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  className="w-full rounded-xl bg-velvet px-4 py-2.5 text-sm text-ivory ring-1 ring-white/10 focus:ring-gold/55 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-[0.2em] text-stone">
                  Outfit / Category (optional)
                </label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="e.g., Bridal Couture · Entry #04"
                  className="w-full rounded-xl bg-velvet px-4 py-2.5 text-sm text-ivory ring-1 ring-white/10 focus:ring-gold/55 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] uppercase tracking-[0.2em] text-stone">
                  Short Note (optional)
                </label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Optional design description"
                  className="w-full rounded-xl bg-velvet px-4 py-2.5 text-sm text-ivory ring-1 ring-white/10 focus:ring-gold/55 focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs text-ivory cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="accent-gold h-4 w-4"
                />
                Active and visible on voting ballot
              </label>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-full px-5 py-2.5 text-xs uppercase tracking-[0.18em] text-stone hover:text-ivory cursor-pointer"
                >
                  Cancel
                </button>
                <BrandButton type="submit" disabled={saving}>
                  {saving ? "Saving..." : editing ? "Save Changes" : "Add Contestant"}
                </BrandButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
