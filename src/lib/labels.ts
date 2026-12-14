import type {
  VehicleStatus,
  RentalStatus,
  RentalOrigin,
  Language,
  UserRole,
  MaintenanceType,
  DocumentKind,
  LoginDevice,
  TaskStatus,
  TaskPriority,
} from "@prisma/client";

export const maintenanceTypeLabels: Record<MaintenanceType, string> = {
  service: "Service",
  repair: "Arreglo",
  expense: "Gasto",
  note: "Nota",
};

// Etiquetas en español (AR) para los enums, para la UI de empleados.

export const vehicleStatusLabels: Record<VehicleStatus, string> = {
  available: "Disponible",
  rented: "Alquilado",
  out_of_service: "Fuera de servicio",
};

export const rentalStatusLabels: Record<RentalStatus, string> = {
  reserved: "Reservado",
  active: "Activo",
  finished: "Finalizado",
  cancelled: "Cancelado",
  out_of_service: "Fuera de servicio",
};

export const rentalOriginLabels: Record<RentalOrigin, string> = {
  vikrentcar: "VikRentCar",
  manual: "Manual",
};

export const languageLabels: Record<Language, string> = {
  es: "Español",
  en: "Inglés",
};

export const userRoleLabels: Record<UserRole, string> = {
  admin: "Administrador",
  empleado: "Empleado",
  finanzas: "Finanzas",
  observador: "Socio", // el valor del enum sigue siendo `observador`; en pantalla es "Socio"
};

/** Tono del `Badge` de rol en /users — mismo criterio de color que usaba el
 *  viejo checkbox "Observador" (naranja), sumando uno por rol nuevo. */
export const userRoleBadgeTone: Record<UserRole, "neutral" | "blue" | "emerald" | "orange"> = {
  empleado: "neutral",
  admin: "blue",
  finanzas: "emerald",
  observador: "orange",
};

export const documentKindLabels: Record<DocumentKind, string> = {
  license: "Licencia de conducir",
  dni: "DNI / Pasaporte",
  passport: "Pasaporte", // legacy: ya no se ofrece en la carga (se usa "dni" = DNI/Pasaporte)
};

export const loginDeviceLabels: Record<LoginDevice, string> = {
  pc: "PC",
  mobile: "Celular",
};

export const taskStatusLabels: Record<TaskStatus, string> = {
  pending: "Pendiente",
  in_progress: "En proceso",
  blocked: "Bloqueada",
  done: "Terminada",
};

export const taskPriorityLabels: Record<TaskPriority, string> = {
  normal: "Normal",
  high: "Alta",
};
