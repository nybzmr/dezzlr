import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DietaryBadge } from './DietaryBadge';

afterEach(() => {
  cleanup();
});

describe('DietaryBadge', () => {
  it('renders clear Pure Veg (Eggless), Contains Egg, and Non-Veg indicators', () => {
    const { rerender } = render(<DietaryBadge dietaryType="VEG" locale="en" />);
    expect(screen.getByText('Veg (Eggless)').closest('[data-dietary-type]')?.getAttribute('data-dietary-type')).toBe('VEG');

    rerender(<DietaryBadge dietaryType="EGG" locale="en" />);
    expect(screen.getByText('Contains Egg').closest('[data-dietary-type]')?.getAttribute('data-dietary-type')).toBe('EGG');

    rerender(<DietaryBadge dietaryType="NON_VEG" locale="en" />);
    expect(screen.getByText('Non-Veg').closest('[data-dietary-type]')?.getAttribute('data-dietary-type')).toBe('NON_VEG');
  });

  it('infers Contains Egg when allergens include EGGS even if dietaryTags say VEG', () => {
    render(<DietaryBadge allergens={['GLUTEN', 'EGGS']} dietaryTags={['VEG']} locale="en" />);
    expect(screen.getByText('Contains Egg')).toBeTruthy();
  });
});
