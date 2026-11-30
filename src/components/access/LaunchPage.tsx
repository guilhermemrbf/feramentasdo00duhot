import { Link, Navigate } from "@tanstack/react-router";
import { OrganicLanding } from "@/components/landing/OrganicLanding";
import { BRAND_MARK, BRAND_NAME } from "@/lib/brand";
import { usePlatformAccess } from "./PlatformAccessProvider";

export function PublicBrand() {
  return (
    <Link to="/" className="launch-brand" aria-label={`${BRAND_NAME}, página inicial`}>
      <img src={BRAND_MARK} width={36} height={36} alt="" />
      <strong>{BRAND_NAME}</strong>
    </Link>
  );
}

export function LaunchPage() {
  const access = usePlatformAccess();
  if (access.user) return <Navigate to="/painel" replace />;
  return <OrganicLanding />;
}
