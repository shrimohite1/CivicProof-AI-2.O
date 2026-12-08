import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../src/App';

describe('FreshFarma App smoke tests', () => {
  it('renders storefront, filters by search and category, adds to cart, and opens Smart Basket', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(
      screen.getByRole('heading', {
        name: /Morning-Harvested Produce, 89% Direct to Smallholder Farmers/i,
      })
    ).toBeInTheDocument();

    // Category filter button interaction
    await user.click(screen.getByRole('button', { name: 'Fruits' }));
    expect(screen.getByText('Ratnagiri Alphonso Mangoes')).toBeInTheDocument();
    expect(
      screen.queryByText('Vine-Ripened Desi Tomatoes')
    ).not.toBeInTheDocument();

    // Reset to All and search
    await user.click(screen.getByRole('button', { name: 'All' }));
    const searchInput = screen.getByLabelText('Search farm produce');
    await user.type(searchInput, 'Palak');
    expect(screen.getByText('Chemical-Free Baby Palak')).toBeInTheDocument();
    expect(
      screen.queryByText('Ratnagiri Alphonso Mangoes')
    ).not.toBeInTheDocument();

    // Add item to Cart and verify Cart count updates
    await user.click(
      screen.getByRole('button', {
        name: 'Add Chemical-Free Baby Palak to cart',
      })
    );
    expect(
      screen.getByRole('button', { name: /Open fair-trade cart with 1 items/i })
    ).toBeInTheDocument();

    // Open Smart Basket modal cleanly and close on Escape
    await user.click(screen.getByRole('button', { name: 'Smart Basket' }));
    expect(
      screen.getByRole('heading', { name: 'Autonomous Smart Basket Planner' })
    ).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('heading', {
        name: 'Autonomous Smart Basket Planner',
      })
    ).not.toBeInTheDocument();
  });
});
