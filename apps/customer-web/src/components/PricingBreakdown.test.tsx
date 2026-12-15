import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { PricingBreakdown } from './PricingBreakdown';

afterEach(() => {
  cleanup();
});

describe('PricingBreakdown', () => {
  it('renders food price, platform fee, and total to pay now without pay-at-pickup wording', () => {
    const { container } = render(
      <PricingBreakdown
        foodSubtotalPaise={10000}
        platformFeePaise={500}
        platformFeeTaxPaise={0}
        totalPayablePaise={10500}
        locale="en"
      />,
    );

    expect(screen.getByText('Food price')).toBeTruthy();
    expect(screen.getByText('₹100')).toBeTruthy();
    expect(screen.getByText('Platform fee')).toBeTruthy();
    expect(screen.getByText('₹5')).toBeTruthy();
    expect(screen.getByText('Total to pay now')).toBeTruthy();
    expect(screen.getByText('₹105')).toBeTruthy();
    expect(container.textContent?.toLowerCase()).not.toContain('pay at pickup');
  });

  it('renders tax line when > 0 and supports Hindi locale', () => {
    render(
      <PricingBreakdown
        foodSubtotalPaise={10000}
        platformFeePaise={500}
        platformFeeTaxPaise={90}
        totalPayablePaise={10590}
        locale="hi"
      />,
    );

    expect(screen.getByText('भोजन मूल्य')).toBeTruthy();
    expect(screen.getByText('प्लेटफ़ॉर्म शुल्क')).toBeTruthy();
    expect(screen.getByText('प्लेटफ़ॉर्म शुल्क कर')).toBeTruthy();
    expect(screen.getByText('अभी कुल भुगतान')).toBeTruthy();
    expect(screen.getByText('₹105.90')).toBeTruthy();
  });

  it('uses "Total paid" / "Amount paid" labels instead of "Total to pay now" for settled or refunded orders', () => {
    const { rerender } = render(
      <PricingBreakdown
        foodSubtotalPaise={27500}
        platformFeePaise={0}
        platformFeeTaxPaise={0}
        totalPayablePaise={27500}
        locale="en"
        mode="paid"
      />,
    );
    expect(screen.getByText('Total paid')).toBeTruthy();
    expect(screen.queryByText('Total to pay now')).toBeNull();

    rerender(
      <PricingBreakdown
        foodSubtotalPaise={14900}
        platformFeePaise={0}
        platformFeeTaxPaise={0}
        totalPayablePaise={14900}
        locale="en"
        mode="refunded"
      />,
    );
    expect(screen.getByText('Amount paid')).toBeTruthy();
    expect(screen.queryByText('Total to pay now')).toBeNull();
  });
});
