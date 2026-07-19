export const UserRole = {
  ADMIN: "admin",
  CUSTOMER: "customer",
  CARRIER: "carrier",
} as const;

export type UserRoleType = (typeof UserRole)[keyof typeof UserRole];

export function isUserRole(value: string): value is UserRoleType {
  return value === UserRole.ADMIN || value === UserRole.CUSTOMER || value === UserRole.CARRIER;
}
