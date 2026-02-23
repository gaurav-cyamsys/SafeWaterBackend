const express = require('express');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, QueryCommand } = require('@aws-sdk/lib-dynamodb');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

// ---------------------- Configuration ----------------------
const REGION = process.env.AWS_REGION || 'ap-south-1';
const TABLE_NAME = 'telemetry_data_v2';
const ITEMS_PER_PAGE = 10;

// AWS SDK v3 client
const ddbClient = new DynamoDBClient({ region: REGION });
const ddbDoc = DynamoDBDocumentClient.from(ddbClient);

// ---------------------- Helper Functions ----------------------
function formatItem(item) {
    const formatted = { ...item };

    // Convert Unix timestamp to readable date & time
    try {
        const dt = new Date(Number(item.DT) * 1000);
        formatted.date = dt.toLocaleDateString('en-IN');
        formatted.time = dt.toLocaleTimeString('en-IN');
    } catch {
        formatted.date = 'Invalid';
        formatted.time = 'Invalid';
    }

    // Format numeric fields
    ['Bat', 'Sol', 'TDS', 'TPW', 'TPA'].forEach((field) => {
        formatted[field] = String(parseInt(Number(item[field]) || 0));
    });

    return formatted;
}

// ---------------------- Routes ----------------------
/**
 * GET /api/data?device=NODE_001&page=1&last_key=1234567890
 */
router.get('/', authenticateToken, async (req, res) => {
    const device = req.query.device;
    const page = parseInt(req.query.page || '1', 10);
    const lastKey = req.query.last_key;
    const tenant = req.user?.tenant;

    if (!device) {
        return res.status(400).json({
            success: false,
            error: "Missing 'device' parameter. Example: /api/data?device=NODE_001",
        });
    }

    if (!tenant) {
        return res.status(403).json({
            success: false,
            error: 'Tenant information missing on token.'
        });
    }

    try {
        // Ensure the requested device belongs to the caller's tenant
        const verifyParams = {
            TableName: TABLE_NAME,
            KeyConditionExpression: 'Device = :device',
            ExpressionAttributeValues: { ':device': device },
            ProjectionExpression: 'D_type',
            Limit: 1
        };

        const deviceCheck = await ddbDoc.send(new QueryCommand(verifyParams));
        const deviceInfo = (deviceCheck.Items || [])[0];

        if (!deviceInfo) {
            return res.status(404).json({
                success: false,
                error: `Device ${device} not found`
            });
        }

        if (deviceInfo.D_type && deviceInfo.D_type !== tenant) {
            return res.status(403).json({
                success: false,
                error: `Device ${device} is not accessible for tenant ${tenant}`
            });
        }

        let ExclusiveStartKey;

        if (lastKey) {
            const parsedKey = Number(lastKey);
            if (isNaN(parsedKey)) {
                return res.status(400).json({ success: false, error: 'Invalid pagination key.' });
            }
            ExclusiveStartKey = { Device: device, DT: parsedKey };
        }

        const params = {
            TableName: TABLE_NAME,
            KeyConditionExpression: 'Device = :device',
            ExpressionAttributeValues: { ':device': device },
            Limit: ITEMS_PER_PAGE,
            ScanIndexForward: false, // descending order
            ...(ExclusiveStartKey && { ExclusiveStartKey }),
        };

        const result = await ddbDoc.send(new QueryCommand(params));
        const items = (result.Items || []).map(formatItem);
        const lastEvaluatedKey = result.LastEvaluatedKey || null;

        const pagination = {
            page,
            has_next_page: !!lastEvaluatedKey,
            next_page: lastEvaluatedKey ? page + 1 : null,
            next_page_key: lastEvaluatedKey ? lastEvaluatedKey.DT : null,
        };

        res.json({
            success: true,
            tenant,
            device,
            count: items.length,
            pagination,
            data: items,
        });
    } catch (err) {
        console.error('DynamoDB Query Error:', err);
        res.status(500).json({
            success: false,
            error: 'Failed to fetch data from DynamoDB.',
            details: err.message,
        });
    }
});

module.exports = router;
