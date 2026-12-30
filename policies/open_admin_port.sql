-- name: Admin port is open to the whole internet
-- severity: HIGH
-- fix: Allow only your own network, or use a VPN.
-- open_ports is a view, see database.go. It holds one row per rule and address.
SELECT o.address,
       group_concat(DISTINCT p.name || ' (port ' || p.port || ')') || ' accepts connections from the whole internet'
FROM open_ports o
JOIN (SELECT 22 AS port, 'SSH' AS name
      UNION ALL SELECT 3389, 'Remote Desktop') AS p
  ON p.port BETWEEN o.from_port AND o.to_port
WHERE o.cidr IN ('0.0.0.0/0', '::/0')
GROUP BY o.address;
