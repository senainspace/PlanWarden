-- name: Database port is open to the whole internet
-- severity: HIGH
-- fix: Allow only the security group of the application.
SELECT o.address,
       group_concat(DISTINCT p.name || ' (port ' || p.port || ')') || ' accepts connections from the whole internet'
FROM open_ports o
JOIN (SELECT 3306 AS port, 'MySQL' AS name
      UNION ALL SELECT 5432, 'PostgreSQL'
      UNION ALL SELECT 6379, 'Redis'
      UNION ALL SELECT 27017, 'MongoDB') AS p
  ON p.port BETWEEN o.from_port AND o.to_port
WHERE o.cidr IN ('0.0.0.0/0', '::/0')
GROUP BY o.address;
