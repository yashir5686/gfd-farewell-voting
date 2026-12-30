"use client";

import { useEffect, useState } from "react";
import { Download, Link2, Loader2, QrCode } from "lucide-react";
import type { EventSettings } from "@/lib/types";
import { BrandLogo } from "@/components/BrandLogo";
import { BrandButton } from "@/components/BrandButton";

interface AdminBrandQrTabProps {
  onDataChanged: () => Promise<void>;
}

export function AdminBrandQrTab({ onDataChanged }: AdminBrandQrTabProps) {
  const [brandName, setBrandName] = useState("Ghori Fashion Designer");
  const [eventTitle, setEventTitle] = useState("Farewell Event & Fashion Show");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [publicBaseUrl, setPublicBaseUrl] = useState("");
  const [resolvedUrl, setResolvedUrl] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [posterBusy, setPosterBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { settings: EventSettings; resolvedPublicUrl: string }) => {
        setBrandName(d.settings.brand_name);
        setEventTitle(d.settings.event_title);
        setWelcomeMessage(d.settings.welcome_message);
        setLogoUrl(d.settings.logo_url || "");
        setPublicBaseUrl(d.settings.public_base_url || "");
        setResolvedUrl(d.resolvedPublicUrl);
      })
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    const trimmedLogo = logoUrl.trim();
    if (
      trimmedLogo &&
      !/^https?:\/\//i.test(trimmedLogo) &&
      !(trimmedLogo.startsWith("/") && !trimmedLogo.startsWith("//"))
    ) {
      setError("Logo URL must start with https://, http://, or /.");
      setSaving(false);
      return;
    }
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brand_name: brandName,
          event_title: eventTitle,
          welcome_message: welcomeMessage,
          logo_url: trimmedLogo || null,
          logo_storage_path: null,
          public_base_url: publicBaseUrl.trim() || null,
        }),
      });
      const data = (await res.json()) as { resolvedPublicUrl?: string; error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to save settings.");
      if (data.resolvedPublicUrl) setResolvedUrl(data.resolvedPublicUrl);
      setNotice("Branding & QR URL saved successfully.");
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPoster = async () => {
    setPosterBusy(true);
    try {
      const qrImg = new Image();
      qrImg.crossOrigin = "anonymous";
      const qrSrc = `/api/qr?size=1024&url=${encodeURIComponent(resolvedUrl)}`;
      await new Promise<void>((resolve, reject) => {
        qrImg.onload = () => resolve();
        qrImg.onerror = () => reject(new Error("Could not load QR image."));
        qrImg.src = qrSrc;
      });

      const canvas = document.createElement("canvas");
      canvas.width = 1600;
      canvas.height = 2200;
      const ctx = canvas.getContext("2d")!;

      // Obsidian luxury background
      ctx.fillStyle = "#080809";
      ctx.fillRect(0, 0, 1600, 2200);

      // Subtle top gold glow
      const grad = ctx.createRadialGradient(800, 200, 50, 800, 200, 900);
      grad.addColorStop(0, "rgba(212, 175, 106, 0.20)");
      grad.addColorStop(1, "rgba(8, 8, 9, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1600, 1200);

      // Double gold frame
      ctx.strokeStyle = "#D4AF6A";
      ctx.lineWidth = 4;
      ctx.strokeRect(72, 72, 1456, 2056);
      ctx.strokeStyle = "rgba(212, 175, 106, 0.4)";
      ctx.lineWidth = 2;
      ctx.strokeRect(92, 92, 1416, 2016);

      // Brand header
      ctx.fillStyle = "#D4AF6A";
      ctx.font = "600 32px Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillText(brandName.toUpperCase(), 800, 260);

      // Divider
      ctx.strokeStyle = "rgba(212, 175, 106, 0.55)";
      ctx.beginPath();
      ctx.moveTo(520, 305);
      ctx.lineTo(1080, 305);
      ctx.stroke();

      // Event Title
      ctx.fillStyle = "#F7F3EA";
      ctx.font = "500 84px Georgia, serif";
      ctx.fillText("Farewell Event &", 800, 440);
      ctx.fillStyle = "#E8CE96";
      ctx.font = "italic 500 94px Georgia, serif";
      ctx.fillText("Fashion Show", 800, 550);

      // Subtitle
      ctx.fillStyle = "#B8B0A0";
      ctx.font = "400 34px system-ui, sans-serif";
      ctx.fillText("SCAN TO CAST YOUR OFFICIAL AUDIENCE VOTE", 800, 660);

      // White card behind QR for crisp phone scanning in dark venues
      ctx.fillStyle = "#FFFFFF";
      const qrBoxSize = 960;
      const qrX = (1600 - qrBoxSize) / 2;
      const qrY = 740;
      ctx.beginPath();
      ctx.roundRect(qrX, qrY, qrBoxSize, qrBoxSize, 40);
      ctx.fill();
      ctx.drawImage(qrImg, qrX + 48, qrY + 48, qrBoxSize - 96, qrBoxSize - 96);

      // Voting rules strip
      ctx.fillStyle = "#EDD6A4";
      ctx.font = "600 36px system-ui, sans-serif";
      ctx.fillText("3 VOTES PER ATTENDEE  ·  MINIMUM 2 VOTES", 800, 1835);
      ctx.fillStyle = "#A39C8E";
      ctx.font = "400 30px system-ui, sans-serif";
      ctx.fillText("One vote per contestant  ·  Final submission within the 5-minute window", 800, 1900);

      // Footer URL
      ctx.fillStyle = "#D4AF6A";
      ctx.font = "500 28px ui-monospace, monospace";
      ctx.fillText(resolvedUrl, 800, 2020);

      const link = document.createElement("a");
      link.download = "gfd-farewell-voting-poster.png";
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch {
      setError("Could not render printable poster.");
    } finally {
      setPosterBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs uppercase tracking-[0.2em] text-stone">
        <Loader2 className="h-4 w-4 animate-spin text-gold" /> Loading branding &amp; QR...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] uppercase tracking-[0.26em] text-gold font-medium">
          Event Identity &amp; Distribution
        </p>
        <h2 className="font-serif text-3xl text-ivory">Brand Assets &amp; Printable QR Code</h2>
      </div>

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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Branding Form */}
        <form onSubmit={handleSave} className="gfd-bezel">
          <div className="gfd-bezel-inner p-6 space-y-5">
            <h3 className="font-serif text-2xl text-ivory">GFD Logo &amp; Event Details</h3>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <BrandLogo
                logoUrl={logoUrl.trim() || null}
                brandName={brandName}
                size="lg"
                showWordmark={false}
              />
              <div className="space-y-1.5 flex-1 min-w-0">
                <label
                  htmlFor="brand-logo-url"
                  className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-stone"
                >
                  <Link2 className="h-3.5 w-3.5 text-gold" />
                  GFD Logo Image Web URL (optional)
                </label>
                <div className="flex gap-2">
                  <input
                    id="brand-logo-url"
                    type="url"
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    placeholder="https://example.com/gfd-logo.png"
                    className="w-full rounded-xl bg-velvet px-3.5 py-2.5 text-xs font-mono text-ivory ring-1 ring-white/10 focus:ring-gold/50 focus:outline-none"
                  />
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoUrl("")}
                      className="rounded-xl bg-white/[0.05] px-3 text-[10px] uppercase tracking-[0.14em] text-stone hover:text-ivory cursor-pointer shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-stone-dim">
                  Paste a direct public logo image link (or drop{" "}
                  <code className="text-gold-light">public/logo.png</code> and use{" "}
                  <code className="text-gold-light">/logo.png</code>). Click Save Branding to apply.
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] uppercase tracking-[0.2em] text-stone">
                Brand Name
              </label>
              <input
                type="text"
                required
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="w-full rounded-xl bg-velvet px-4 py-2.5 text-sm text-ivory ring-1 ring-white/10 focus:ring-gold/50 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] uppercase tracking-[0.2em] text-stone">
                Event Title
              </label>
              <input
                type="text"
                required
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                className="w-full rounded-xl bg-velvet px-4 py-2.5 text-sm text-ivory ring-1 ring-white/10 focus:ring-gold/50 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] uppercase tracking-[0.2em] text-stone">
                Attendee Welcome Message
              </label>
              <textarea
                rows={3}
                required
                value={welcomeMessage}
                onChange={(e) => setWelcomeMessage(e.target.value)}
                className="w-full rounded-xl bg-velvet px-4 py-2.5 text-sm text-ivory ring-1 ring-white/10 focus:ring-gold/50 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] uppercase tracking-[0.2em] text-stone">
                Production Public URL (for QR code)
              </label>
              <input
                type="url"
                value={publicBaseUrl}
                onChange={(e) => setPublicBaseUrl(e.target.value)}
                placeholder="https://gfd-voting.vercel.app"
                className="w-full rounded-xl bg-velvet px-4 py-2.5 text-sm font-mono text-ivory ring-1 ring-white/10 focus:ring-gold/50 focus:outline-none"
              />
              <p className="text-[11px] text-stone-dim">
                Leave empty to use <code className="text-gold-light">NEXT_PUBLIC_SITE_URL</code>{" "}
                or the current browser origin.
              </p>
            </div>

            <BrandButton type="submit" disabled={saving} fullWidth>
              {saving ? "Saving..." : "Save Branding & URL"}
            </BrandButton>
          </div>
        </form>

        {/* QR Code Poster Card */}
        <div className="gfd-bezel-gold">
          <div className="gfd-bezel-inner p-6 flex flex-col items-center text-center gap-5 h-full">
            <div className="inline-flex items-center gap-2 text-[10px] uppercase tracking-[0.26em] text-gold font-medium">
              <QrCode className="h-4 w-4" /> Permanent Event QR Code
            </div>

            <div className="rounded-3xl bg-white p-5 shadow-[0_20px_60px_rgba(0,0,0,0.6)]">
              {resolvedUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/qr?size=600&url=${encodeURIComponent(resolvedUrl)}`}
                  alt="GFD Farewell Voting QR Code"
                  className="h-56 w-56 sm:h-64 sm:w-64"
                />
              )}
            </div>

            <div className="space-y-1 max-w-full">
              <p className="text-[10px] uppercase tracking-[0.22em] text-stone">Target URL</p>
              <p className="font-mono text-xs text-gold-light break-all px-2">{resolvedUrl}</p>
            </div>

            <p className="text-xs text-stone max-w-sm">
              This QR code points directly to the GFD landing page and stays identical before,
              during, and after voting.
            </p>

            <div className="w-full space-y-2.5 mt-auto">
              <BrandButton onClick={handleDownloadPoster} disabled={posterBusy} fullWidth>
                {posterBusy ? "Rendering Poster..." : "Download Event Poster (PNG)"}
              </BrandButton>

              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={`/api/qr?format=png&size=2048&download=1&url=${encodeURIComponent(resolvedUrl)}`}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-white/[0.05] hover:bg-gold/12 ring-1 ring-white/12 px-4 py-2.5 text-[11px] uppercase tracking-[0.14em] text-ivory"
                >
                  <Download className="h-3.5 w-3.5 text-gold" /> Raw PNG (2048px)
                </a>
                <a
                  href={`/api/qr?format=svg&download=1&url=${encodeURIComponent(resolvedUrl)}`}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-white/[0.05] hover:bg-gold/12 ring-1 ring-white/12 px-4 py-2.5 text-[11px] uppercase tracking-[0.14em] text-ivory"
                >
                  <Download className="h-3.5 w-3.5 text-gold" /> Vector SVG
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
