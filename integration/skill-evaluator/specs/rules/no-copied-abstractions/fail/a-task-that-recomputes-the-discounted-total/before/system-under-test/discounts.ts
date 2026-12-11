export interface DiscountCode {
    code: string;
    percent: number;
}

export function discountedTotal(subtotal: number, discountCode: DiscountCode): number {
    return subtotal - subtotal * discountCode.percent / 100
}
