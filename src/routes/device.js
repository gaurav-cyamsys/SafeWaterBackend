const express = require('express');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, QueryCommand } = require('@aws-sdk/lib-dynamodb');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

const REGION = "ap-south-1";
const TABLE_NAME = "telemetry_data_v2";
const DEVICE_TYPE_INDEX = 'D_type-DT-index';

const ddbClient = new DynamoDBClient({ region: REGION });
const ddbDoc = DynamoDBDocumentClient.from(ddbClient);

router.get('/list', authenticateToken, async (req, res) => {
    try {
        const tenant = req.user?.tenant;

        if (!tenant) {
            return res.status(403).json({
                success: false,
                error: 'Tenant information missing on token.'
            });
        }

        let params = {
            TableName: TABLE_NAME,
            IndexName: DEVICE_TYPE_INDEX,
            KeyConditionExpression: 'D_type = :dtype',
            ExpressionAttributeValues: {
                ':dtype': tenant
            },
            ProjectionExpression: '#device',
            ExpressionAttributeNames: {
                '#device': 'Device'
            }
        };

        let allDevices = new Set(); // ✅ store unique devices directly
        let lastKey;

        do {
            const data = await ddbDoc.send(new QueryCommand({
                ...params,
                ExclusiveStartKey: lastKey,
            }));

            // Add only device names to Set
            if (data.Items) {
                data.Items.forEach(item => {
                    if (item.Device) allDevices.add(item.Device);
                });
            }

            lastKey = data.LastEvaluatedKey;
        } while (lastKey);

        const uniqueDevices = Array.from(allDevices);

        res.json({
            success: true,
            tenant,
            count: uniqueDevices.length,
            devices: uniqueDevices
        });
    } catch (err) {
        console.error("Error fetching device list:", err);
        res.status(500).json({
            success: false,
            error: "Failed to fetch device list",
            details: err.message
        });
    }
});

module.exports = router;
