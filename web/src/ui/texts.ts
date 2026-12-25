import type { Problem } from '../account/server';

const PROBLEMS: Readonly<Record<Problem, string>> = {
  offline: "Server javob bermayapti. O'yin davom etadi, lekin hech narsa saqlanmaydi.",
  invalid_request: "Ma'lumot noto'g'ri. Tekshirib, qayta urinib ko'ring.",
  foreign_request: "So'rov rad etildi. Sahifani yangilang.",
  not_signed_in: 'Seans tugagan. Qaytadan kiring.',
  nickname_taken: 'Bu taxallus band. Boshqasini tanlang.',
  bad_credentials: "Taxallus yoki parol noto'g'ri.",
  too_many_attempts: "Juda ko'p urinish bo'ldi. 15 daqiqadan keyin qayta urinib ko'ring.",
  unknown_car: 'Bunday mashina topilmadi.',
  unknown_city: 'Bunday shahar topilmadi.',
  car_already_owned: 'Bu mashina sizda bor.',
  car_not_owned: 'Bu mashina hali sizniki emas.',
  not_enough_money: "Pul yetarli emas.",
  unknown_ride: 'Bu safar topilmadi.',
  impossible_ride: "Server bu safarni qabul qilmadi.",
};

export function problemText(problem: Problem): string {
  return PROBLEMS[problem] ?? PROBLEMS.invalid_request;
}

/** 1500000 -> "1 500 000 so'm", with spaces that do not break. */
export function money(sum: number): string {
  const digits = String(Math.abs(sum)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
  return `${sum < 0 ? '−' : ''}${digits}\u00a0so'm`;
}

export function distance(metres: number): string {
  return metres < 1000 ? `${Math.round(metres)}\u00a0m` : `${(metres / 1000).toFixed(1).replace('.', ',')}\u00a0km`;
}
