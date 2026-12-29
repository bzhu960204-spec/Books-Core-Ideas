import { NavLink } from 'react-router-dom';
import ThemeSwitcher from './ThemeSwitcher';

export default function Sidebar() {
  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <div>
          <div className="sidebar-logo">Books Core Ideas</div>
          <div className="sidebar-subtitle">Your personal reading journal</div>
        </div>
        <ThemeSwitcher />
      </div>
      <nav className="sidebar-nav">
        <NavLink to="/" end className={({ isActive }) => isActive ? 'active' : ''}>
          <span>📚</span> My Library
        </NavLink>
        <NavLink to="/collections" className={({ isActive }) => isActive ? 'active' : ''}>
          <span>🗂️</span> Collections
        </NavLink>
        <NavLink to="/favorites" className={({ isActive }) => isActive ? 'active' : ''}>
          <span>⭐</span> Favorite Chapters
        </NavLink>
        <NavLink to="/passages" className={({ isActive }) => isActive ? 'active' : ''}>
          <span>📑</span> Saved Passages
        </NavLink>
        <NavLink to="/reviews" className={({ isActive }) => isActive ? 'active' : ''}>
          <span>📝</span> Review Bank
        </NavLink>
        <NavLink to="/bookmarks" className={({ isActive }) => isActive ? 'active' : ''}>
          <span>🔖</span> Bookmarks
        </NavLink>
        <NavLink to="/phone-sync" className={({ isActive }) => isActive ? 'active' : ''}>
          <span>📱</span> Phone Sync
        </NavLink>
      </nav>
    </aside>
  );
}
