import * as fs from 'node:fs';
import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

/**
 * This package is INDEPENDENT of the app code: it never reads backend/ or frontend/ source. It is handed two BUILT artifacts
 * through CDK context and fails with a clear message if they are missing:
 *   -c apiBundleDir=<dir containing index.js, the bundled Lambda>   (backend: `npm run bundle:lambda`)
 *   -c siteDir=<dir containing the built dashboard>                  (frontend: `npm run build`)
 */
function artifactDir(scope: Construct, key: string, hint: string): string {
  const value = scope.node.tryGetContext(key);
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Missing CDK context "${key}". ${hint}`);
  }
  const abs = path.resolve(value);
  if (!fs.existsSync(abs)) throw new Error(`CDK context "${key}" points to ${abs}, which does not exist. ${hint}`);
  return abs;
}

/**
 * One stack, one request path:
 *
 *   Browser -> CloudFront --(default)------> S3 (React dashboard, private bucket via OAC)
 *                         \--(/feedback*)--> API Gateway HTTP API -> Lambda (NestJS) -> DynamoDB
 *                                                                          \-> Secrets Manager (model API key)
 *
 * Serving UI and API from ONE CloudFront origin means the dashboard uses relative URLs (no CORS, no base-URL config).
 *
 * NOT DEPLOYED. The repository in the app is still in-memory (see DECISIONS.md); the table is the target store and
 * the app's FeedbackRepository is the seam where a DynamoDB adapter would plug in.
 */
export class FeedbackIntakeStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // --- Data -------------------------------------------------------------------------------------------------
    const table = new dynamodb.Table(this, 'FeedbackTable', {
      partitionKey: { name: 'id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.RETAIN, // user feedback is data; never delete with the stack
    });

    // --- Secret: model API key. Created empty; the value is set out-of-band, never in code or the template ----
    const modelKey = new secretsmanager.Secret(this, 'ModelApiKey', {
      description: 'API key for the AI provider used by the extractor',
    });

    // --- API --------------------------------------------------------------------------------------------------
    const apiBundleDir = artifactDir(this, 'apiBundleDir', 'Build it first: `npm run bundle:lambda` in backend/, then pass -c apiBundleDir=<path>.');
    const siteDir = artifactDir(this, 'siteDir', 'Build it first: `npm run build` in frontend/, then pass -c siteDir=<path>.');

    const apiFn = new lambda.Function(this, 'ApiFunction', {
      code: lambda.Code.fromAsset(apiBundleDir),
      handler: 'index.handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      // Must exceed the extractor timeout (EXTRACTOR_TIMEOUT_MS) x 2 attempts, or Lambda kills the request mid-retry.
      timeout: cdk.Duration.seconds(50),
      logGroup: new logs.LogGroup(this, 'ApiLogs', { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: cdk.RemovalPolicy.DESTROY }),
      environment: {
        AI_PROVIDER: 'anthropic',
        ANTHROPIC_SECRET_ARN: modelKey.secretArn,
        EXTRACTOR_TIMEOUT_MS: '20000',
        TABLE_NAME: table.tableName,
      },
    });
    modelKey.grantRead(apiFn);
    table.grantReadWriteData(apiFn);

    const httpApi = new apigwv2.HttpApi(this, 'HttpApi', {
      description: 'Feedback Intake API',
      defaultIntegration: new HttpLambdaIntegration('ApiIntegration', apiFn),
    });
    // Basic abuse protection: every call can trigger a paid model request.
    const stage = httpApi.defaultStage?.node.defaultChild as apigwv2.CfnStage;
    stage.defaultRouteSettings = { throttlingBurstLimit: 20, throttlingRateLimit: 10 };

    // --- Dashboard --------------------------------------------------------------------------------------------
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true, // static build output only; safe to recreate
    });

    const apiOrigin = new origins.HttpOrigin(cdk.Fn.select(2, cdk.Fn.split('/', httpApi.apiEndpoint)));

    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      defaultRootObject: 'index.html',
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      additionalBehaviors: {
        '/feedback*': {
          origin: apiOrigin,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED, // the list changes on every submit
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
    });

    new s3deploy.BucketDeployment(this, 'DeploySite', {
      sources: [s3deploy.Source.asset(siteDir)],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ['/*'],
    });

    // --- Outputs ----------------------------------------------------------------------------------------------
    new cdk.CfnOutput(this, 'DashboardUrl', { value: `https://${distribution.distributionDomainName}` });
    new cdk.CfnOutput(this, 'ModelSecretArn', { value: modelKey.secretArn, description: 'Set the API key value here after deploy' });
  }
}
