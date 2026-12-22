import { Link } from 'react-router-dom';
import { ThemeToggle } from './theme-toggle';
import { useTheme } from '@/context/theme-provider';
import { embedded } from '@/lib/hub';

export const Navbar = () => {
	const { theme } = useTheme();
	const base = import.meta.env.BASE_URL || '/';

	if (embedded) {
		return (
			<nav className='px-3 pt-3 flex justify-end md:absolute md:right-0 md:top-0'>
				<ThemeToggle />
			</nav>
		);
	}

	return (
		<nav className='p-3 md:p-5 flex justify-between items-center'>
			<Link to='/'>
				<img src={`${base}images/${theme == 'dark' ? 'd-' : ''}logo.svg`} alt='Guess the price logo' className='w-[180px] md:w-[260px]' />
			</Link>
			<div>
				<ThemeToggle />
			</div>
		</nav>
	);
};
