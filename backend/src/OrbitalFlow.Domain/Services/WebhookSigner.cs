using System.Security.Cryptography;
using System.Text;

namespace OrbitalFlow.Domain.Services;

public sealed record SignedWebhookResult(
    string SignatureHeader,
    string SignatureHex,
    long TimestampUnix,
    string SignedContent);

public sealed record WebhookVerifyResult(
    bool Valid,
    string Reason,
    long? TimestampUnix,
    string? ExpectedSignatureHex);

public static class WebhookSigner
{
    public static SignedWebhookResult Sign(string secret, string payload, long timestampUnix)
    {
        var signedContent = $"{timestampUnix}.{payload}";
        var keyBytes = Encoding.UTF8.GetBytes(secret);
        var messageBytes = Encoding.UTF8.GetBytes(signedContent);

        var macBytes = HMACSHA256.HashData(keyBytes, messageBytes);
        var hex = Convert.ToHexStringLower(macBytes);
        var header = $"t={timestampUnix},v1={hex}";

        return new SignedWebhookResult(
            SignatureHeader: header,
            SignatureHex: hex,
            TimestampUnix: timestampUnix,
            SignedContent: signedContent);
    }

    public static WebhookVerifyResult Verify(
        string secret,
        string payload,
        string signatureHeader,
        long nowUnix,
        long toleranceSeconds = 300)
    {
        if (string.IsNullOrWhiteSpace(signatureHeader))
        {
            return new WebhookVerifyResult(false, "MALFORMED_HEADER", null, null);
        }

        long? parsedTs = null;
        string? parsedSig = null;

        foreach (var part in signatureHeader.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var idx = part.IndexOf('=');
            if (idx <= 0) continue;
            var key = part[..idx].Trim();
            var value = part[(idx + 1)..].Trim();

            if (key == "t" && long.TryParse(value, out var ts))
            {
                parsedTs = ts;
            }
            else if (key == "v1" && value.Length == 64)
            {
                parsedSig = value.ToLowerInvariant();
            }
        }

        if (parsedTs is null || parsedSig is null)
        {
            return new WebhookVerifyResult(false, "MALFORMED_HEADER", null, null);
        }

        if (Math.Abs(nowUnix - parsedTs.Value) > toleranceSeconds)
        {
            return new WebhookVerifyResult(false, "TIMESTAMP_OUT_OF_TOLERANCE", parsedTs, null);
        }

        var expected = Sign(secret, payload, parsedTs.Value);
        var expectedBytes = Encoding.ASCII.GetBytes(expected.SignatureHex);
        var actualBytes = Encoding.ASCII.GetBytes(parsedSig);

        var equal = expectedBytes.Length == actualBytes.Length &&
                    CryptographicOperations.FixedTimeEquals(expectedBytes, actualBytes);

        if (!equal)
        {
            return new WebhookVerifyResult(false, "SIGNATURE_MISMATCH", parsedTs, expected.SignatureHex);
        }

        return new WebhookVerifyResult(true, "VERIFIED", parsedTs, expected.SignatureHex);
    }
}
