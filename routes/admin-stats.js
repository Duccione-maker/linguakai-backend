/**
 * Admin Statistics Routes
 * Endpoints for admin dashboard API usage tracking
 */

const express = require('express');
const router = express.Router();
const apiTracker = require('../services/api-usage-tracker');

// GET /api/admin/api-usage - Get all API usage stats
router.get('/api-usage', async (req, res) => {
  try {
    const stats = apiTracker.getAllStats();

    res.json({
      success: true,
      data: stats,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error getting API usage stats:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve API usage statistics'
    });
  }
});

// POST /api/admin/api-usage/reset - Reset all counters
router.post('/api-usage/reset', async (req, res) => {
  try {
    const stats = apiTracker.resetUsage();

    res.json({
      success: true,
      message: 'API usage statistics reset successfully',
      data: stats
    });
  } catch (error) {
    console.error('Error resetting API usage stats:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to reset API usage statistics'
    });
  }
});

// GET /api/admin/api-usage/history - Get usage history (last 30 days)
router.get('/api-usage/history', async (req, res) => {
  try {
    const history = apiTracker.getHistory();

    res.json({
      success: true,
      data: history,
      count: history.length
    });
  } catch (error) {
    console.error('Error getting API usage history:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to retrieve API usage history'
    });
  }
});

// GET /api/admin/api-usage/export - Export to CSV
router.get('/api-usage/export', async (req, res) => {
  try {
    const stats = apiTracker.getAllStats();
    const history = apiTracker.getHistory();

    // CSV Header
    const headers = [
      'Data',
      'API',
      'Chiamate',
      'Unità Consumate',
      'Costo ($)',
      'Percentuale Usata (%)'
    ];

    const rows = [];

    // Add current day stats
    const apiNames = {
      openai: 'OpenAI GPT',
      claude: 'Claude AI',
      azure_speech: 'Azure Speech TTS',
      azure_pronunciation: 'Azure Pronuncia',
      google_translate: 'Google Translate',
      simli: 'Simli Avatar'
    };

    const unitNames = {
      openai: 'tokens',
      claude: 'tokens',
      azure_speech: 'caratteri',
      azure_pronunciation: 'secondi',
      google_translate: 'caratteri',
      simli: 'minuti'
    };

    // Current day
    Object.entries(stats.apis).forEach(([apiKey, api]) => {
      const units = api.tokens || api.characters || api.seconds || api.minutes || 0;
      rows.push([
        stats.date,
        apiNames[apiKey] || apiKey,
        api.calls || 0,
        units,
        (api.cost || 0).toFixed(6),
        (api.percentUsed || 0).toFixed(2)
      ]);
    });

    // Add total row for current day
    rows.push([
      stats.date,
      'TOTALE GIORNALIERO',
      Object.values(stats.apis).reduce((sum, api) => sum + (api.calls || 0), 0),
      '-',
      (stats.totalCost || 0).toFixed(6),
      '-'
    ]);

    // Add separator
    rows.push(['', '', '', '', '', '']);

    // Add history
    history.forEach(day => {
      Object.entries(day).forEach(([apiKey, api]) => {
        if (apiKey === 'date') return;
        if (typeof api !== 'object') return;

        const units = api.tokens || api.characters || api.seconds || api.minutes || 0;
        rows.push([
          day.date,
          apiNames[apiKey] || apiKey,
          api.calls || 0,
          units,
          (api.cost || 0).toFixed(6),
          '-'
        ]);
      });
    });

    // Build CSV
    const csvContent = [
      headers.join(';'),
      ...rows.map(row => row.join(';'))
    ].join('\n');

    // Add BOM for Excel compatibility with UTF-8
    const bom = '\uFEFF';
    const csvWithBom = bom + csvContent;

    // Set headers for download
    const filename = `api-usage-${stats.date}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    res.send(csvWithBom);
  } catch (error) {
    console.error('Error exporting API usage:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to export API usage statistics'
    });
  }
});

module.exports = router;
