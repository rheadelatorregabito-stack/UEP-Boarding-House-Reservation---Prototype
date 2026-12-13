import { fireEvent, render, screen, within } from '@testing-library/react';
import BoarderTopBar from './BoarderTopBar';
import SocialLinks from '../shared/SocialLinks';

const badge = () => within(screen.getByRole('banner'));

test('shows the profile picture when there is one, otherwise the first letter', () => {
  const { rerender } = render(<BoarderTopBar role="owner" name="Lourdes Cabal" photo="/api/owners/1/avatar?v=1" />);
  expect(screen.getByRole('banner').querySelector('img')).toHaveAttribute('src', '/api/owners/1/avatar?v=1');
  expect(badge().queryByText('L')).not.toBeInTheDocument();

  rerender(<BoarderTopBar role="owner" name="Lourdes Cabal" photo={null} />);
  expect(screen.getByRole('banner').querySelector('img')).toBeNull();
  expect(badge().getByText('L')).toBeInTheDocument();
});

test('falls back to the letter when the picture cannot be loaded, and tries a new picture again', () => {
  const { rerender } = render(<BoarderTopBar role="boarder" name="Ana Reyes" photo="/gone.png" />);
  fireEvent.error(screen.getByRole('banner').querySelector('img'));
  expect(badge().getByText('A')).toBeInTheDocument();

  rerender(<BoarderTopBar role="boarder" name="Ana Reyes" photo="/new.png" />);
  expect(screen.getByRole('banner').querySelector('img')).toHaveAttribute('src', '/new.png');
});

test('SocialLinks shows only safe links, opening in a new tab with clear names', () => {
  render(<SocialLinks name="Lourdes Cabal" links={{ facebook: 'facebook.com/lourdes', instagram: 'javascript:alert(1)', messenger: '' }} />);
  const links = screen.getAllByRole('link');
  expect(links).toHaveLength(1);
  expect(links[0]).toHaveAccessibleName('Lourdes Cabal on Facebook (opens in a new tab)');
  expect(links[0]).toHaveAttribute('href', 'https://facebook.com/lourdes');
  expect(links[0]).toHaveAttribute('target', '_blank');
  expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getByRole('list', { name: "Lourdes Cabal's social links" })).toBeInTheDocument();
});
