/**
 * The colleague package (B33): `scripts/package.ps1` builds it with WAYPOINT_PACKAGE=1, and
 * vite.config.ts passes that in as __WAYPOINT_PACKAGE__. In the package, sign-in, SharePoint and
 * Teams are off and not mentioned, even if a .env file were present: maps stay on that computer.
 */
export const isPackage: boolean = typeof __WAYPOINT_PACKAGE__ !== 'undefined' && __WAYPOINT_PACKAGE__ === true;
