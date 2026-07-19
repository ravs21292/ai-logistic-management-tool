import type { UserRoleType } from "./roles.js";

declare module "socket.io" {
  interface SocketData {
    userId: string;
    role: UserRoleType;
  }
}

export {};
