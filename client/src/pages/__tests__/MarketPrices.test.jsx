import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import MarketPrices from '../MarketPrices';

const marketCache = vi.hoisted(() => new Map());
vi.mock('../../marketPriceCache', () => ({
    MARKET_CACHE_URLS: {
        latest: '/api/market/prices/latest', trends: '/api/market/prices/trends',
        crops: '/api/market/crops', mandis: '/api/market/mandis',
        defaultHistory: '/api/market/prices/crop/wheat?days=30'
    },
    getLocalMarketResponse: vi.fn((key) => marketCache.get(key) || null),
    getCachedMarketResponse: vi.fn(async (key) => marketCache.get(key) || null),
    saveMarketResponse: vi.fn(async (key, data) => {
        marketCache.set(key, { data, savedAt: '2026-12-25T10:00:00.000Z' });
        return true;
    })
}));

let currentUser = { id: 'farmer-1', email: 'farmer@agrigrow.com', role: 'farmer' };
let mockIsAuthenticated = true;
let onlineSpy;

// Mock contexts
vi.mock('../../context/AuthContext', () => ({
    useAuth: () => ({
        authHeaders: () => ({ Authorization: 'Bearer test-token' }),
        isAuthenticated: mockIsAuthenticated,
        user: currentUser
    })
}));

vi.mock('../../context/LanguageContext', () => ({
    useLanguage: () => ({ t: (key) => key })
}));

describe('MarketPrices', () => {
    const mockReportedPrices = [
        {
            _id: 'report-price-1',
            cropName: 'wheat',
            market: 'Sargodha Mandi',
            province: 'Punjab',
            price: { min: 4000, max: 4400, average: 4200, unit: 'per_40kg' },
            isVerified: false,
            moderationStatus: 'pending',
            date: new Date().toISOString(),
            submittedBy: { _id: 'farmer-1', name: 'Farmer One', email: 'farmer@agrigrow.com' }
        }
    ];

    beforeEach(() => {
        currentUser = { id: 'farmer-1', email: 'farmer@agrigrow.com', role: 'farmer' };
        mockIsAuthenticated = true;
        marketCache.clear();
        onlineSpy = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);

        global.fetch = vi.fn((url, options = {}) => {
            if (url.includes('/api/market/prices/latest')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ data: [] })
                });
            }
            if (url.includes('/api/market/my-prices')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ data: mockReportedPrices })
                });
            }
            if (url.includes('/api/market/moderation-queue')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ data: mockReportedPrices })
                });
            }
            if (url.includes('/api/market/prices/trends')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ data: [] })
                });
            }
            if (url.includes('/api/market/crops')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ data: ['wheat', 'cotton'] })
                });
            }
            if (url.includes('/api/market/mandis')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ data: ['Lahore Mandi'] })
                });
            }
            if (url.includes('/api/market/prices/crop/')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ data: [] })
                });
            }
            if (options.method === 'PATCH' && url.includes('/api/market/prices/report-price-1/approve')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ success: true, message: 'Market price approved and published to the app' })
                });
            }
            if (options.method === 'PATCH' && url.includes('/api/market/prices/report-price-1/reject')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ success: true, message: 'Market price submission has been rejected' })
                });
            }
            if (options.method === 'DELETE' && url.includes('/api/market/prices/report-price-1')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ success: true, message: 'Market price record deleted successfully.' })
                });
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
        });

        vi.spyOn(window, 'confirm').mockImplementation(() => true);
        vi.spyOn(window, 'prompt').mockImplementation(() => 'Inaccurate mandi rate');
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('renders market prices and allows farmer to view reported rates with no delete button', async () => {
        currentUser = { id: 'farmer-1', email: 'farmer@agrigrow.com', role: 'farmer' };

        render(
            <BrowserRouter>
                <MarketPrices />
            </BrowserRouter>
        );

        expect(screen.getByText('market.title')).toBeInTheDocument();

        // Switch to "My Reported Rates" tab
        const myReportsTab = await screen.findByRole('button', { name: /My Reported Rates/i });
        fireEvent.click(myReportsTab);

        // Verify the reported rate row is visible with pending badge
        await waitFor(() => {
            expect(screen.getByText('Sargodha Mandi')).toBeInTheDocument();
            expect(screen.getByText(/Pending Admin Approval/i)).toBeInTheDocument();
        });

        // Regular farmer MUST NOT see a delete button
        expect(screen.queryByRole('button', { name: /Delete/i })).not.toBeInTheDocument();
    });

    it('allows admin to approve, reject, and delete a reported market price', async () => {
        currentUser = { id: 'admin-1', email: 'admin@agrigrow.com', role: 'admin' };

        render(
            <BrowserRouter>
                <MarketPrices />
            </BrowserRouter>
        );

        // Admin should see Moderation Queue tab
        const modTab = await screen.findByRole('button', { name: /Moderation Queue/i });
        expect(modTab).toBeInTheDocument();
        fireEvent.click(modTab);

        // Verify moderation row is displayed
        await waitFor(() => {
            expect(screen.getByText('Sargodha Mandi')).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /✅ Approve/i })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /❌ Reject/i })).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /🗑️ Delete/i })).toBeInTheDocument();
        });

        // Click Approve
        const approveBtn = screen.getByRole('button', { name: /✅ Approve/i });
        fireEvent.click(approveBtn);

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith(
                '/api/market/prices/report-price-1/approve',
                expect.objectContaining({ method: 'PATCH' })
            );
        });

        // Click Reject
        const rejectBtn = screen.getByRole('button', { name: /❌ Reject/i });
        fireEvent.click(rejectBtn);

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith(
                '/api/market/prices/report-price-1/reject',
                expect.objectContaining({ method: 'PATCH' })
            );
        });

        // Click Delete
        const deleteBtn = screen.getByRole('button', { name: /🗑️ Delete/i });
        fireEvent.click(deleteBtn);

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith(
                '/api/market/prices/report-price-1',
                expect.objectContaining({ method: 'DELETE' })
            );
        });
    });

    it('refreshes prices when clicking the Refresh Prices button', async () => {
        currentUser = { id: 'farmer-1', email: 'farmer@agrigrow.com', role: 'farmer' };

        render(
            <BrowserRouter>
                <MarketPrices />
            </BrowserRouter>
        );

        const refreshBtn = await screen.findByRole('button', { name: /Refresh Prices/i });
        expect(refreshBtn).toBeInTheDocument();
        await waitFor(() => expect(refreshBtn).toBeEnabled());
        expect(screen.getByText(/Updated:/i)).toBeInTheDocument();

        // Clear previous fetch calls
        global.fetch.mockClear();

        fireEvent.click(refreshBtn);

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith('/api/market/prices/latest', expect.objectContaining({ cache: 'no-store' }));
            expect(screen.getByText(/Market prices updated! Checked latest mandi logs./i)).toBeInTheDocument();
        });
    });

    it('allows admin to trigger live scraper with Sync Live AMIS button', async () => {
        currentUser = { id: 'admin-1', email: 'admin@agrigrow.com', role: 'admin' };

        render(
            <BrowserRouter>
                <MarketPrices />
            </BrowserRouter>
        );

        const syncBtn = await screen.findByRole('button', { name: /Sync Live AMIS/i });
        expect(syncBtn).toBeInTheDocument();
        await waitFor(() => expect(syncBtn).toBeEnabled());

        global.fetch.mockImplementation((url, options = {}) => {
            if (url.includes('/api/market/scrape-now') && options.method === 'POST') {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ message: 'Live scrape complete', data: { unique: 5 } })
                });
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [] }) });
        });

        fireEvent.click(syncBtn);

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith(
                '/api/market/scrape-now',
                expect.objectContaining({ method: 'POST' })
            );
            expect(screen.getByText(/AMIS live sync complete! Scraped & verified 5 commodity rates./i)).toBeInTheDocument();
        });
    });

    it('limits initial displayed prices to 10 and expands with Show More button and collapses with Show Less', async () => {
        currentUser = { id: 'farmer-1', email: 'farmer@agrigrow.com', role: 'farmer' };

        const mockFifteenPrices = Array.from({ length: 15 }, (_, i) => ({
            _id: `price-${i + 1}`,
            cropName: 'wheat',
            market: `Mandi City ${i + 1}`,
            province: 'Punjab',
            price: { min: 3800, max: 4200, average: 4000, unit: 'per_40kg' },
            isVerified: true,
            moderationStatus: 'approved',
            date: new Date().toISOString()
        }));

        global.fetch.mockImplementation((url) => {
            if (url.includes('/api/market/prices/latest')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ data: mockFifteenPrices })
                });
            }
            if (url.includes('/api/market/crops')) {
                return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: ['wheat'] }) });
            }
            if (url.includes('/api/market/mandis')) {
                return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [] }) });
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [] }) });
        });

        render(
            <BrowserRouter>
                <MarketPrices />
            </BrowserRouter>
        );

        // Initial view should show 10 of 15 prices
        await waitFor(() => {
            expect(screen.getByText(/Showing/i)).toBeInTheDocument();
            expect(screen.getByText('Mandi City 2')).toBeInTheDocument();
            expect(screen.getByText('Mandi City 10')).toBeInTheDocument();
            expect(screen.queryByText('Mandi City 11')).not.toBeInTheDocument();
        });

        const showMoreBtn = screen.getByRole('button', { name: /Show More/i });
        expect(showMoreBtn).toBeInTheDocument();

        // Click Show More
        fireEvent.click(showMoreBtn);

        // All 15 should now be visible
        await waitFor(() => {
            expect(screen.getByText('Mandi City 11')).toBeInTheDocument();
            expect(screen.getByText('Mandi City 15')).toBeInTheDocument();
            expect(screen.getByRole('button', { name: /Show Less/i })).toBeInTheDocument();
        });

        // Click Show Less
        const showLessBtn = screen.getByRole('button', { name: /Show Less/i });
        fireEvent.click(showLessBtn);

        // Collapsed back to 10
        await waitFor(() => {
            expect(screen.queryByText('Mandi City 11')).not.toBeInTheDocument();
        });
    });

    it('shows login gate when user is logged out', async () => {
        mockIsAuthenticated = false;
        render(
            <BrowserRouter>
                <MarketPrices />
            </BrowserRouter>
        );

        expect(screen.getByText(/Log In to View Market Prices/i)).toBeInTheDocument();
        expect(screen.queryByText(/Punjab Mandis/i)).not.toBeInTheDocument();
        mockIsAuthenticated = true;
    });

    it('shows previously fetched AMIS rates offline without inventing replacement prices', async () => {
        const amisRate = {
            _id: 'amis-1', cropName: 'wheat', market: 'Vehari Mandi', province: 'Punjab',
            price: { min: 3900, max: 4100, average: 4000, unit: 'per_100kg' },
            source: 'amis-scraper', isVerified: true, date: '2026-12-24T08:00:00.000Z'
        };
        global.fetch.mockImplementation((url) => Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ data: url.includes('/prices/latest') ? [amisRate] : [] })
        }));

        const view = render(<BrowserRouter><MarketPrices /></BrowserRouter>);
        await waitFor(() => expect(marketCache.get('/api/market/prices/latest')?.data).toEqual([amisRate]));
        view.unmount();

        onlineSpy.mockReturnValue(false);
        global.fetch.mockRejectedValue(new Error('Offline'));
        global.fetch.mockClear();
        render(<BrowserRouter><MarketPrices /></BrowserRouter>);

        expect(await screen.findByText('Vehari Mandi')).toBeInTheDocument();
        expect(screen.getByText('Offline mode')).toBeInTheDocument();
        expect(screen.getByText(/Turn on mobile data or Wi-Fi to get the latest AMIS prices/i)).toBeInTheDocument();
        expect(screen.queryByText('Lahore Mandi')).not.toBeInTheDocument();
        expect(global.fetch).not.toHaveBeenCalledWith('/api/market/prices/latest', expect.anything());

        const refreshedRate = { ...amisRate, _id: 'amis-2', market: 'Multan Mandi', price: { ...amisRate.price, average: 4300 } };
        onlineSpy.mockReturnValue(true);
        global.fetch.mockImplementation((url) => Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ data: url.includes('/prices/latest') ? [refreshedRate] : [] })
        }));
        fireEvent.online(window);

        expect(await screen.findByText('Multan Mandi')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText('Offline mode')).not.toBeInTheDocument());
        expect(marketCache.get('/api/market/prices/latest')?.data).toEqual([refreshedRate]);
    });

    it('explains how to get prices when the device is offline before any rates were saved', async () => {
        onlineSpy.mockReturnValue(false);
        render(<BrowserRouter><MarketPrices /></BrowserRouter>);

        expect(await screen.findByText(/No mandi rates have been saved on this device yet/i)).toBeInTheDocument();
        expect(screen.getByText(/No mandi rates available yet/i)).toBeInTheDocument();
    });

    it('clears the saved-data banner when the market server recovers without a browser online event', async () => {
        const cachedRate = {
            _id: 'old-rate', cropName: 'wheat', market: 'Vehari Mandi', province: 'Punjab',
            price: { average: 4000, unit: 'per_100kg' }, date: '2026-12-24T08:00:00.000Z'
        };
        marketCache.set('/api/market/prices/latest', { data: [cachedRate], savedAt: '2026-12-25T10:00:00.000Z' });
        global.fetch.mockImplementation((url) => url.includes('/prices/latest')
            ? Promise.reject(new Error('Market API temporarily unavailable'))
            : Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [] }) }));

        render(<BrowserRouter><MarketPrices /></BrowserRouter>);
        expect(await screen.findByText('Live market data unavailable')).toBeInTheDocument();
        expect(screen.getByText('Vehari Mandi')).toBeInTheDocument();

        const currentRate = { ...cachedRate, _id: 'new-rate', market: 'Multan Mandi' };
        global.fetch.mockImplementation((url) => Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ data: url.includes('/prices/latest') ? [currentRate] : [] })
        }));
        fireEvent.focus(window);

        expect(await screen.findByText('Multan Mandi')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText('Live market data unavailable')).not.toBeInTheDocument());
    });

    it('refreshes saved rates as soon as the app connection returns', async () => {
        const savedRate = {
            _id: 'saved', cropName: 'wheat', market: 'Vehari Mandi', province: 'Punjab',
            price: { average: 4000, unit: 'per_100kg' }, date: '2026-12-24T08:00:00.000Z'
        };
        marketCache.set('/api/market/prices/latest', { data: [savedRate], savedAt: '2026-12-25T10:00:00.000Z' });
        global.fetch.mockImplementation((url) => url.includes('/prices/latest')
            ? Promise.reject(new Error('Market unavailable'))
            : Promise.resolve({ ok: true, json: () => Promise.resolve({ data: [] }) }));

        const view = render(<BrowserRouter><MarketPrices isOnline={false} /></BrowserRouter>);
        expect(await screen.findByText('Offline mode')).toBeInTheDocument();

        const currentRate = { ...savedRate, _id: 'current', market: 'Lahore Mandi' };
        global.fetch.mockImplementation((url) => Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ data: url.includes('/prices/latest') ? [currentRate] : [] })
        }));
        view.rerender(<BrowserRouter><MarketPrices isOnline={true} /></BrowserRouter>);

        expect(await screen.findByText('Lahore Mandi')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText('Offline mode')).not.toBeInTheDocument());
    });

    it('shows saved rates and history immediately when the app detects offline during stalled requests', async () => {
        const savedRate = {
            _id: 'saved', cropName: 'wheat', market: 'Vehari Mandi', province: 'Punjab',
            price: { average: 4000, unit: 'per_100kg' }, date: '2026-12-24T08:00:00.000Z'
        };
        marketCache.set('/api/market/prices/latest', { data: [savedRate], savedAt: '2026-12-25T10:00:00.000Z' });
        marketCache.set('/api/market/prices/crop/wheat?days=30', { data: [savedRate], savedAt: '2026-12-25T10:00:00.000Z' });
        global.fetch.mockImplementation(() => new Promise(() => {}));

        const view = render(<BrowserRouter><MarketPrices isOnline={true} /></BrowserRouter>);
        expect(await screen.findByText('Vehari Mandi')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByText('Loading historical price logs...')).not.toBeInTheDocument());

        global.fetch.mockClear();
        view.rerender(<BrowserRouter><MarketPrices isOnline={false} /></BrowserRouter>);
        expect(await screen.findByText('Offline mode')).toBeInTheDocument();
        expect(screen.getByText('Vehari Mandi')).toBeInTheDocument();
        expect(screen.queryByText('Loading historical price logs...')).not.toBeInTheDocument();
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('keeps saved AMIS rates and history visible after leaving and reopening the market page offline', async () => {
        const savedRate = {
            _id: 'saved', cropName: 'wheat', market: 'Vehari Mandi', province: 'Punjab',
            price: { average: 4000, unit: 'per_100kg' }, date: '2026-12-24T08:00:00.000Z'
        };
        marketCache.set('/api/market/prices/latest', { data: [savedRate], savedAt: '2026-12-25T10:00:00.000Z' });
        marketCache.set('/api/market/prices/crop/wheat?days=30', { data: [savedRate], savedAt: '2026-12-25T10:00:00.000Z' });
        onlineSpy.mockReturnValue(false);
        global.fetch.mockClear();

        const firstVisit = render(<BrowserRouter><MarketPrices isOnline={false} /></BrowserRouter>);
        expect(screen.getByText('Vehari Mandi')).toBeInTheDocument();
        expect(screen.queryByText('Fetching local mandi prices...')).not.toBeInTheDocument();
        expect(screen.queryByText('Loading historical price logs...')).not.toBeInTheDocument();

        firstVisit.unmount();
        render(<BrowserRouter><MarketPrices isOnline={false} /></BrowserRouter>);
        expect(screen.getByText('Vehari Mandi')).toBeInTheDocument();
        expect(screen.queryByText('Fetching local mandi prices...')).not.toBeInTheDocument();
        expect(screen.queryByText('Loading historical price logs...')).not.toBeInTheDocument();
        expect(global.fetch).not.toHaveBeenCalled();
    });
});

