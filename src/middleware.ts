import { type NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PUBLIC_ROUTES = ["/login", "/teklif-onizleme"];

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  "https://placeholder-url.supabase.co";

const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "placeholder-anon-key";

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_ROUTES.some((route) => pathname.startsWith(route));
  const isServerAction = request.headers.has("next-action");

  // Server Action isteklerinde middleware HTML yönlendirmesi yapamaz (aksi halde "unexpected response" hatası verir)
  if (isServerAction) {
    return supabaseResponse;
  }

  // Login olmayan kullanıcı → login'e yönlendir
  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Login olmuş kullanıcı login'e girerse → rolüne göre yönlendir
  if (user && pathname === "/login") {
    const role = request.cookies.get("app_active_role")?.value;
    const url = request.nextUrl.clone();
    if (role === "depo") {
      url.pathname = "/depo-takip";
    } else if (role === "sofor") {
      url.pathname = "/sevkiyat";
    } else if (role === "tali_bayi" || role === "bayi") {
      url.pathname = "/bayi-siparis/yeni";
    } else if (role === "satis") {
      url.pathname = "/teklifler";
    } else {
      url.pathname = "/dashboard";
    }
    return NextResponse.redirect(url);
  }

  // Rol bazlı sayfa koruması (Sunucu seviyesinde anında yönlendirme)
  if (user && !pathname.startsWith("/api") && !pathname.startsWith("/auth")) {
    const role = request.cookies.get("app_active_role")?.value;
    if (role === "depo") {
      // Depo Sorumlusu: Depo Takip, Sevkiyat ve Kırıklar modüllerine erişebilir
      const isAllowedDepo =
        pathname.startsWith("/depo-takip") ||
        pathname.startsWith("/sevkiyat") ||
        pathname.startsWith("/kiriklar") ||
        pathname.startsWith("/takvim") ||
        pathname.startsWith("/gorevler");
      if (!isAllowedDepo && pathname !== "/login") {
        const url = request.nextUrl.clone();
        url.pathname = "/depo-takip";
        return NextResponse.redirect(url);
      }
    } else if (role === "sofor") {
      // Şoför: Sevkiyat ve Otobil GPS modüllerine erişebilir (Depo Takip kapalı)
      const isAllowedSofor =
        pathname.startsWith("/sevkiyat") ||
        pathname.startsWith("/otobil-gps") ||
        pathname.startsWith("/takvim") ||
        pathname.startsWith("/gorevler");
      if (!isAllowedSofor && pathname !== "/login") {
        const url = request.nextUrl.clone();
        url.pathname = "/sevkiyat";
        return NextResponse.redirect(url);
      }
    } else if (role === "tali_bayi" || role === "bayi") {
      const allowedBayi = ["/bayi-siparis", "/urunler", "/stok", "/portallar"];
      const isAllowed = allowedBayi.some((r) => pathname.startsWith(r)) && !pathname.startsWith("/urunler/yeni");
      if (!isAllowed && pathname !== "/login") {
        const url = request.nextUrl.clone();
        url.pathname = "/bayi-siparis/yeni";
        return NextResponse.redirect(url);
      }
    } else if (role === "satis") {
      const allowedSatis = [
        "/teklif",
        "/teklifler",
        "/satis",
        "/satislar",
        "/odemeler",
        "/bayi-siparisleri",
        "/sevkiyat",
        "/depo-takip",
        "/kiriklar",
        "/musteriler",
        "/urunler",
        "/stok",
        "/arama",
        "/takvim",
        "/gorevler",
        "/proje-takip",
      ];
      const isAllowed = allowedSatis.some((r) => pathname.startsWith(r));
      if (!isAllowed && pathname !== "/login") {
        const url = request.nextUrl.clone();
        url.pathname = "/teklifler";
        return NextResponse.redirect(url);
      }
    } else if (role === "muhasebe1") {
      const forbiddenMuhasebe1 = [
        "/personel",
        "/kiralar",
        "/ortak-cari",
        "/finans",
        "/raporlar",
        "/kullanicilar",
        "/ayarlar",
        "/audit",
      ];
      if (forbiddenMuhasebe1.some((prefix) => pathname.startsWith(prefix))) {
        const url = request.nextUrl.clone();
        url.pathname = "/dashboard";
        return NextResponse.redirect(url);
      }
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
