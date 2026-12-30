package main

import (
	"database/sql"

	_ "modernc.org/sqlite" // registers the "sqlite" driver
)

// schema creates the one table that holds the plan, and two views on top of it.
//
// open_ports helps the port rules. Terraform can describe an open port in three ways, and
// the view turns all of them into the same shape: one row per rule and address.
// Protocol -1 means every port.
//
// internet_access lists what the whole internet can reach. The map in the web app shows it.
// Being on this list is not always a problem: a web shop needs an open port 443.
const schema = `
CREATE TABLE resources (address TEXT, type TEXT, config TEXT);

CREATE VIEW open_ports AS
WITH rules AS (
    -- 1. "ingress" blocks inside a security group
    SELECT r.address, rule.value AS body, json_extract(rule.value, '$.protocol') AS protocol
    FROM resources r, json_each(r.config, '$.ingress') AS rule
    WHERE r.type = 'aws_security_group'
    UNION ALL
    -- 2. the older separate rule resource
    SELECT address, config, json_extract(config, '$.protocol')
    FROM resources
    WHERE type = 'aws_security_group_rule' AND json_extract(config, '$.type') = 'ingress'
    UNION ALL
    -- 3. the newer separate rule resource
    SELECT address, config, json_extract(config, '$.ip_protocol')
    FROM resources
    WHERE type = 'aws_vpc_security_group_ingress_rule'
),
addresses AS (
    SELECT rules.*, c.value AS cidr FROM rules, json_each(body, '$.cidr_blocks') AS c
    UNION ALL
    SELECT rules.*, c.value FROM rules, json_each(body, '$.ipv6_cidr_blocks') AS c
    UNION ALL
    SELECT rules.*, json_extract(body, '$.cidr_ipv4') FROM rules
    UNION ALL
    SELECT rules.*, json_extract(body, '$.cidr_ipv6') FROM rules
)
SELECT address,
       cidr,
       CASE protocol WHEN '-1' THEN 0     ELSE json_extract(body, '$.from_port') END AS from_port,
       CASE protocol WHEN '-1' THEN 65535 ELSE json_extract(body, '$.to_port')   END AS to_port
FROM addresses
WHERE cidr IS NOT NULL AND protocol IN ('tcp', '6', '-1');

CREATE VIEW internet_access AS
SELECT address,
       CASE WHEN from_port = to_port                   THEN 'port ' || from_port
            WHEN from_port = 0 AND to_port >= 65535    THEN 'every port'
            ELSE 'ports ' || from_port || ' to ' || to_port
       END AS access
FROM open_ports
WHERE cidr IN ('0.0.0.0/0', '::/0')
UNION
SELECT address, 'public files'
FROM resources
WHERE type = 'aws_s3_bucket_acl' AND json_extract(config, '$.acl') IN ('public-read', 'public-read-write')
UNION
SELECT address, 'public address'
FROM resources
WHERE (type = 'aws_db_instance' AND json_extract(config, '$.publicly_accessible') = 1)
   OR (type = 'aws_instance'    AND json_extract(config, '$.associate_public_ip_address') = 1)
   OR (type = 'aws_lb'          AND json_extract(config, '$.internal') = 0);
`

// openDB creates an in-memory database and fills it with the plan.
func openDB(resources []Resource) (*sql.DB, error) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		return nil, err
	}
	// Every new connection to ":memory:" would get its own empty database.
	db.SetMaxOpenConns(1)

	if err := fill(db, resources); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func fill(db *sql.DB, resources []Resource) error {
	if _, err := db.Exec(schema); err != nil {
		return err
	}
	for _, r := range resources {
		if r.Config == "" {
			continue // a deleted resource has no settings left to check
		}
		_, err := db.Exec(`INSERT INTO resources VALUES (?, ?, ?)`, r.Address, r.Type, r.Config)
		if err != nil {
			return err
		}
	}
	// Rules only need to read, so writing is switched off from here on.
	_, err := db.Exec(`PRAGMA query_only = ON`)
	return err
}
