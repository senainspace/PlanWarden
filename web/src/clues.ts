import type { LevelItem } from "./api";

// Clue is one setting in plain words. It says what the setting does, not if that is good or bad.
export interface Clue {
  setting: string;
  meaning: string;
}

type Settings = Record<string, unknown>;

const list = (value: unknown): Settings[] => (Array.isArray(value) ? value : value && typeof value === "object" ? [value as Settings] : []);
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : value ? [String(value)] : []);

function who(rule: Settings): string {
  const from = [...texts(rule.cidr_blocks), ...texts(rule.ipv6_cidr_blocks), ...texts(rule.cidr_ipv4), ...texts(rule.cidr_ipv6)];
  if (from.some((c) => c === "0.0.0.0/0" || c === "::/0")) return "Everyone on the internet";
  if (from.length > 0) return `Only computers in the network ${from.join(", ")}`;
  return "Only one group of our own servers";
}

function door(rule: Settings): Clue {
  const { from_port: from, to_port: to } = rule;
  const all = rule.protocol === "-1" || rule.ip_protocol === "-1";
  const ports = all ? "every port" : from === to ? `port ${from}` : `ports ${from} to ${to}`;
  return { setting: ports, meaning: `${who(rule)} can knock on ${ports}.` };
}

const onOff = (settings: Settings, name: string, on: string, off: string): Clue[] => [
  { setting: `${name} = ${settings[name] === true}`, meaning: settings[name] === true ? on : off },
];

// clues picks the settings that matter for the rules. Everything else is behind "All settings".
export function clues(item: LevelItem): Clue[] {
  const s = item.settings;
  if (!s) return [{ setting: "delete", meaning: "This resource will be deleted." }];
  switch (item.type) {
    case "aws_db_instance":
      return [
        ...onOff(s, "publicly_accessible", "The database has an address on the internet.", "The database can only be reached from inside."),
        ...onOff(s, "storage_encrypted", "The data is scrambled. A stolen disk is useless.", "The data is stored as it is. A stolen disk can be read."),
        ...onOff(s, "deletion_protection", "Nobody can delete it by mistake.", "One wrong command can delete it."),
        { setting: `backup_retention_period = ${s.backup_retention_period ?? "unknown"}`, meaning: s.backup_retention_period === 0 ? "No old copies are kept." : typeof s.backup_retention_period === "number" ? `Copies are kept for ${s.backup_retention_period} days.` : "It is not known yet how long copies are kept." },
      ];
    case "aws_ebs_volume":
      return onOff(s, "encrypted", "The data is scrambled. A stolen disk is useless.", "The data is stored as it is. A stolen disk can be read.");
    case "aws_s3_bucket_acl":
      return [{ setting: `acl = "${s.acl}"`, meaning: s.acl === "public-read" ? "Everyone can open the files." : s.acl === "public-read-write" ? "Everyone can open and change the files." : "Only the owner can open the files." }];
    case "aws_s3_bucket_public_access_block": {
      const names = ["block_public_acls", "block_public_policy", "ignore_public_acls", "restrict_public_buckets"];
      return names.map((n) => ({ setting: `${n} = ${s[n] === true}`, meaning: s[n] === true ? "This lock is closed." : "This lock is open." }));
    }
    case "aws_instance": {
      const tokens = list(s.metadata_options)[0]?.http_tokens;
      return [
        { setting: `http_tokens = ${tokens ? `"${tokens}"` : "not known yet"}`, meaning: tokens === "optional" ? "A program can read the server's secret keys without a token." : tokens === "required" ? "A program needs a token to read the server's secret keys." : "It is not known yet if secret keys need a token." },
        ...(s.associate_public_ip_address === true ? [{ setting: "associate_public_ip_address = true", meaning: "The server has an address on the internet." }] : []),
      ];
    }
    case "aws_security_group": {
      const doors = list(s.ingress).map(door);
      return doors.length > 0 ? doors : [{ setting: "no ingress", meaning: "There are no doors written in this group." }];
    }
    case "aws_vpc_security_group_ingress_rule":
      return [door(s)];
    case "aws_security_group_rule":
      return s.type === "ingress" ? [door(s)] : [{ setting: `type = "${s.type}"`, meaning: "This rule is for traffic that goes out." }];
    case "aws_lb":
      return onOff(s, "internal", "It only takes visitors from inside.", "It takes visitors from the internet, and passes them on to the servers.");
    case "aws_iam_policy":
    case "aws_iam_role_policy":
    case "aws_iam_user_policy": {
      let policy: Settings = {};
      try { policy = JSON.parse(String(s.policy)); } catch { return [{ setting: "policy", meaning: "The permissions are not known yet." }]; }
      return list(policy.Statement).map((st) => {
        const actions = texts(st.Action), on = texts(st.Resource);
        const what = actions.some((a) => a === "*" || a === "*:*") ? "do everything" : `use ${actions.join(", ")}`;
        return { setting: `${st.Effect} ${actions.join(", ")}`, meaning: `${st.Effect === "Allow" ? "It may" : "It may not"} ${what} on ${on.includes("*") ? "everything in the account" : on.join(", ")}.` };
      });
    }
  }
  return [];
}
