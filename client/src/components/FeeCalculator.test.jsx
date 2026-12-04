import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import FeeCalculator, { FEE_CONFIG } from './FeeCalculator.jsx';

describe('FeeCalculator', () => {
  it('renders published one-off charges and updates a custom estimate', () => {
    render(<FeeCalculator />);

    expect(screen.getByText('Custody quote calculator')).toBeInTheDocument();
    expect(screen.getByText(`£${FEE_CONFIG.inbound.toFixed(2)}`)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Estimated value (£)'), {
      target: { value: '500000' }
    });
    expect(screen.getByText('£1,750.00')).toBeInTheDocument();
  });
});
